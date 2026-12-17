require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const PDFDocument = require('pdfkit');
const { stringify } = require('csv-stringify/sync');
const { pool, initializeDatabase } = require('./db');

const app = express();
app.use(helmet({ crossOriginResourcePolicy: false }));
app.use(cors({ origin: process.env.FRONTEND_URL || '*' }));
app.use(express.json({ limit: '10mb' }));
app.use(morgan('dev'));

const JWT_SECRET = process.env.JWT_SECRET || 'development-secret';
const asyncRoute = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const ok = (res, data, message) => res.json({ success: true, message, data });

function auth(req, res, next) {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!token) return res.status(401).json({ success: false, message: 'Authentication required' });
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ success: false, message: 'Session expired or invalid token' });
  }
}

function allow(...roles) {
  return (req, res, next) => roles.includes(req.user.role)
    ? next()
    : res.status(403).json({ success: false, message: 'Permission denied' });
}

async function nextDocument(type, prefix) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query('INSERT INTO document_sequences(document_type,prefix,last_number) VALUES(?,?,0) ON DUPLICATE KEY UPDATE prefix=VALUES(prefix)', [type, prefix]);
    await conn.query('UPDATE document_sequences SET last_number=last_number+1 WHERE document_type=?', [type]);
    const [rows] = await conn.query('SELECT prefix,last_number FROM document_sequences WHERE document_type=?', [type]);
    await conn.commit();
    return `${rows[0].prefix}-${new Date().getFullYear()}-${String(rows[0].last_number).padStart(4, '0')}`;
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}

app.get('/api/health', (req, res) => ok(res, { status: 'ok' }, 'NOVA TECH API is running'));

app.post('/api/auth/login', asyncRoute(async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) return res.status(400).json({ success: false, message: 'Email and password are required' });
  const [rows] = await pool.query(`SELECT u.*,r.name role FROM users u JOIN roles r ON r.id=u.role_id WHERE u.email=? AND u.status='active'`, [email]);
  if (!rows.length || !(await bcrypt.compare(password, rows[0].password_hash))) {
    return res.status(401).json({ success: false, message: 'Invalid email or password' });
  }
  const user = rows[0];
  const token = jwt.sign({ id: user.id, name: user.name, email: user.email, role: user.role }, JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES_IN || '8h' });
  ok(res, { token, user: { id: user.id, name: user.name, email: user.email, role: user.role } }, 'Login successful');
}));
app.post('/api/auth/logout', auth, (req, res) => ok(res, null, 'Logged out'));
app.post('/api/auth/forgot-password', (req, res) => ok(res, null, 'If the account exists, reset instructions will be sent'));

app.get('/api/customers', auth, asyncRoute(async (req, res) => {
  const search = `%${req.query.search || ''}%`;
  const [rows] = await pool.query(`SELECT * FROM customers WHERE (name LIKE ? OR mobile LIKE ? OR email LIKE ?) ORDER BY name`, [search, search, search]);
  ok(res, rows);
}));
app.post('/api/customers', auth, asyncRoute(async (req, res) => {
  const c = req.body;
  if (!c.name || !c.mobile) return res.status(400).json({ success: false, message: 'Name and mobile number are required' });
  const [r] = await pool.query(`INSERT INTO customers(name,mobile,email,address,city,state,pin_code,customer_type,gstin,notes,status) VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
    [c.name, c.mobile, c.email || null, c.address || null, c.city || null, c.state || null, c.pin_code || null, c.customer_type || 'Retail', c.gstin || null, c.notes || null, c.status || 'active']);
  ok(res, { id: r.insertId }, 'Customer created');
}));
app.get('/api/customers/:id', auth, asyncRoute(async (req, res) => {
  const [rows] = await pool.query('SELECT * FROM customers WHERE id=?', [req.params.id]);
  if (!rows.length) return res.status(404).json({ success: false, message: 'Customer not found' });
  const [quotations] = await pool.query('SELECT * FROM quotations WHERE customer_id=? ORDER BY created_at DESC', [req.params.id]);
  const [invoices] = await pool.query('SELECT * FROM invoices WHERE customer_id=? ORDER BY invoice_date DESC', [req.params.id]);
  const [payments] = await pool.query('SELECT * FROM payments WHERE customer_id=? ORDER BY payment_date DESC', [req.params.id]);
  ok(res, { ...rows[0], quotations, invoices, payments });
}));
app.put('/api/customers/:id', auth, asyncRoute(async (req, res) => {
  const c = req.body;
  await pool.query(`UPDATE customers SET name=?,mobile=?,email=?,address=?,city=?,state=?,pin_code=?,customer_type=?,gstin=?,notes=?,status=? WHERE id=?`,
    [c.name, c.mobile, c.email || null, c.address || null, c.city || null, c.state || null, c.pin_code || null, c.customer_type || 'Retail', c.gstin || null, c.notes || null, c.status || 'active', req.params.id]);
  ok(res, null, 'Customer updated');
}));
app.delete('/api/customers/:id', auth, allow('Administrator', 'Manager'), asyncRoute(async (req, res) => {
  await pool.query(`UPDATE customers SET status='inactive' WHERE id=?`, [req.params.id]);
  ok(res, null, 'Customer deactivated');
}));

app.post('/api/calculator/calculate', auth, asyncRoute(async (req, res) => {
  const { width, height, quantity = 1, shutter_count = 2, profile_id } = req.body;
  if (!width || !height || !profile_id) return res.status(400).json({ success: false, message: 'Width, height and profile are required' });
  const [profiles] = await pool.query('SELECT * FROM profiles WHERE id=? AND status="active"', [profile_id]);
  if (!profiles.length) return res.status(400).json({ success: false, message: 'Active profile not found' });
  const [settingsRows] = await pool.query('SELECT * FROM company_settings LIMIT 1');
  const settings = settingsRows[0] || { standard_divisor: 19, multiplication_rate: 175 };
  const profile = profiles[0];
  const divisor = Number(settings.standard_divisor);
  const factor = Number(profile.weight) / divisor;
  const frame = 2 * Number(width) + 2 * Number(height);
  const sash = (Number(shutter_count) * 2 * Number(height)) + 2 * Number(width);
  const interlock = Number(shutter_count) >= 3 ? 4 * Number(height) : 2 * Number(height);
  const components = [
    { component_name: 'Frame', running_feet: frame },
    { component_name: `${shutter_count}-Shutter Sash`, running_feet: sash },
    { component_name: 'Bead', running_feet: sash },
    { component_name: 'Interlock', running_feet: interlock }
  ].map(c => ({ ...c, profile_id: profile.id, profile_weight: Number(profile.weight), profile_factor: factor,
    component_value: c.running_feet * factor, component_cost: c.running_feet * factor * Number(settings.multiplication_rate) }));
  const finalCost = components.reduce((sum, c) => sum + c.component_cost, 0) * Number(quantity);
  ok(res, { width: Number(width), height: Number(height), quantity: Number(quantity), shutter_count: Number(shutter_count), profile,
    components, additional_charges: 0, final_cost: Number(finalCost.toFixed(2)) });
}));
app.post('/api/calculator/save', auth, asyncRoute(async (req, res) => {
  const c = req.body;
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [r] = await conn.query(`INSERT INTO calculator_records(customer_id,project_name,model_id,width,height,quantity,shutter_count,unit,additional_charges,final_cost,created_by) VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
      [c.customer_id || null, c.project_name || null, c.model_id || null, c.width, c.height, c.quantity, c.shutter_count, c.unit || 'ft', c.additional_charges || 0, c.final_cost || 0, req.user.id]);
    for (const i of c.components || []) {
      await conn.query(`INSERT INTO calculator_items(calculator_id,component_name,running_feet,profile_id,profile_weight,profile_factor,component_value,component_cost) VALUES(?,?,?,?,?,?,?,?)`,
        [r.insertId, i.component_name, i.running_feet, i.profile_id, i.profile_weight, i.profile_factor, i.component_value, i.component_cost]);
    }
    await conn.commit();
    ok(res, { id: r.insertId }, 'Calculation saved');
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}));
app.get('/api/calculator/history', auth, asyncRoute(async (req, res) => {
  const [rows] = await pool.query(`SELECT cr.*,c.name customer_name,c.mobile customer_mobile,c.email customer_email,c.address customer_address,c.city customer_city,c.state customer_state,c.pin_code customer_pin_code,c.gstin customer_gstin,wm.name model_name FROM calculator_records cr LEFT JOIN customers c ON c.id=cr.customer_id LEFT JOIN window_models wm ON wm.id=cr.model_id ORDER BY cr.created_at DESC`);
  ok(res, rows);
}));

for (const table of ['profiles', 'window_models', 'additional_charges']) {
  app.get(`/api/${table}`, auth, asyncRoute(async (req, res) => {
    const [rows] = await pool.query(`SELECT * FROM ${table} ORDER BY id DESC`);
    ok(res, rows);
  }));
  app.post(`/api/${table}`, auth, allow('Administrator', 'Manager'), asyncRoute(async (req, res) => {
    const fields = Object.keys(req.body).filter(k => k !== 'id');
    const [r] = await pool.query(`INSERT INTO ${table}(${fields.join(',')}) VALUES(${fields.map(() => '?').join(',')})`, fields.map(k => req.body[k]));
    ok(res, { id: r.insertId }, 'Record created');
  }));
  app.put(`/api/${table}/:id`, auth, allow('Administrator', 'Manager'), asyncRoute(async (req, res) => {
    const fields = Object.keys(req.body).filter(k => k !== 'id');
    await pool.query(`UPDATE ${table} SET ${fields.map(k => `${k}=?`).join(',')} WHERE id=?`, [...fields.map(k => req.body[k]), req.params.id]);
    ok(res, null, 'Record updated');
  }));
}

app.get('/api/quotations', auth, asyncRoute(async (req, res) => {
  const [rows] = await pool.query(`SELECT q.*,c.name customer_name,c.mobile customer_mobile FROM quotations q JOIN customers c ON c.id=q.customer_id ORDER BY q.created_at DESC`);
  ok(res, rows);
}));
app.post('/api/quotations', auth, asyncRoute(async (req, res) => {
  const q = req.body;
  if (!q.customer_id) return res.status(400).json({ success: false, message: 'Customer is required' });
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const number = await nextDocument('quotation', q.prefix || 'QT');
    const items = q.items || [];
    const subtotal = items.reduce((sum, i) => sum + Number(i.width || 0) * Number(i.height || 0) * Number(i.quantity || 1) * Number(i.price_per_sft || 0), 0);
    const additional = Number(q.additional_charges || 0);
    const discount = Number(q.discount || 0);
    const gstRate = q.gst_enabled ? Number(q.gst_rate || 18) : 0;
    const gst = Number(((subtotal + additional - discount) * gstRate / 100).toFixed(2));
    const finalAmount = Number(subtotal + additional - discount + gst);
    const [r] = await conn.query(`INSERT INTO quotations(quotation_number,customer_id,project_id,quotation_date,subtotal,additional_charges,discount,gst_enabled,gst_rate,gst_amount,final_amount,status,notes,created_by) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [number, q.customer_id, q.project_id || null, q.quotation_date || new Date().toISOString().slice(0, 10), subtotal, additional, discount, q.gst_enabled ? 1 : 0, gstRate, gst, finalAmount, q.status || 'Draft', q.notes || null, req.user.id]);
    for (const i of items) {
      const sft = Number(i.width || 0) * Number(i.height || 0) * Number(i.quantity || 1);
      await conn.query(`INSERT INTO quotation_items(quotation_id,description,width,height,quantity,total_sft,price_per_sft,amount) VALUES(?,?,?,?,?,?,?,?)`,
        [r.insertId, i.description, i.width || null, i.height || null, i.quantity || 1, sft, i.price_per_sft || 0, sft * Number(i.price_per_sft || 0)]);
    }
    await conn.commit();
    ok(res, { id: r.insertId, quotation_number: number, final_amount: finalAmount }, 'Quotation created');
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}));
app.get('/api/quotations/:id', auth, asyncRoute(async (req, res) => {
  const [headers] = await pool.query(`SELECT q.*,c.name customer_name,c.mobile,c.email,c.address,c.city,c.state,c.pin_code,c.gstin FROM quotations q JOIN customers c ON c.id=q.customer_id WHERE q.id=?`, [req.params.id]);
  if (!headers.length) return res.status(404).json({ success: false, message: 'Quotation not found' });
  const [items] = await pool.query('SELECT * FROM quotation_items WHERE quotation_id=?', [req.params.id]);
  ok(res, { ...headers[0], items });
}));
app.put('/api/quotations/:id', auth, asyncRoute(async (req, res) => {
  await pool.query('UPDATE quotations SET status=? WHERE id=?', [req.body.status || 'Draft', req.params.id]);
  ok(res, null, 'Quotation status updated');
}));

app.get('/api/invoices', auth, asyncRoute(async (req, res) => {
  const [rows] = await pool.query(`SELECT i.*,c.name customer_name,c.mobile FROM invoices i JOIN customers c ON c.id=i.customer_id ORDER BY i.created_at DESC`);
  ok(res, rows);
}));
app.post('/api/invoices', auth, asyncRoute(async (req, res) => {
  const i = req.body;
  if (!i.customer_id) return res.status(400).json({ success: false, message: 'Customer is required' });
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const number = await nextDocument('invoice', i.prefix || 'GST');
    const items = i.items || [];
    const subtotal = items.reduce((sum, x) => sum + Number(x.quantity || 1) * Number(x.unit_price || 0), 0);
    const rate = Number(i.gst_rate || 18);
    const additional = Number(i.additional_charges || 0);
    const discount = Number(i.discount || 0);
    let cgst = 0, sgst = 0, igst = 0;
    if (i.invoice_type === 'inter') igst = (subtotal + additional - discount) * rate / 100;
    else { cgst = (subtotal + additional - discount) * rate / 200; sgst = cgst; }
    const grand = Number(subtotal + additional - discount + cgst + sgst + igst);
    const [r] = await conn.query(`INSERT INTO invoices(invoice_number,customer_id,project_id,invoice_date,place_of_supply,invoice_type,subtotal,gst_rate,cgst,sgst,igst,additional_charges,discount,grand_total,status,created_by) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [number, i.customer_id, i.project_id || null, i.invoice_date || new Date().toISOString().slice(0, 10), i.place_of_supply || null, i.invoice_type || 'intra', subtotal, rate, cgst, sgst, igst, additional, discount, grand, i.status || 'Draft', req.user.id]);
    for (const x of items) {
      const taxable = Number(x.quantity || 1) * Number(x.unit_price || 0);
      const itemCgst = i.invoice_type === 'inter' ? 0 : taxable * rate / 200;
      const itemIgst = i.invoice_type === 'inter' ? taxable * rate / 100 : 0;
      await conn.query(`INSERT INTO invoice_items(invoice_id,description,hsn_sac,quantity,unit_price,taxable_value,gst_rate,cgst,sgst,igst) VALUES(?,?,?,?,?,?,?,?,?,?)`,
        [r.insertId, x.description || '', x.hsn_sac || '', x.quantity || 1, x.unit_price || 0, taxable, rate, itemCgst, itemCgst, itemIgst]);
    }
    await conn.commit();
    ok(res, { id: r.insertId, invoice_number: number, grand_total: grand }, 'GST invoice created');
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}));
app.get('/api/invoices/:id', auth, asyncRoute(async (req, res) => {
  const [headers] = await pool.query(`SELECT i.*,c.name customer_name,c.mobile,c.email,c.address,c.city,c.state,c.pin_code,c.gstin FROM invoices i JOIN customers c ON c.id=i.customer_id WHERE i.id=?`, [req.params.id]);
  if (!headers.length) return res.status(404).json({ success: false, message: 'Invoice not found' });
  const [items] = await pool.query('SELECT * FROM invoice_items WHERE invoice_id=?', [req.params.id]);
  ok(res, { ...headers[0], items });
}));

app.get('/api/non-gst-bills', auth, asyncRoute(async (req, res) => {
  const [rows] = await pool.query(`SELECT b.*,c.name customer_name,c.mobile FROM non_gst_bills b JOIN customers c ON c.id=b.customer_id ORDER BY b.created_at DESC`);
  ok(res, rows);
}));
app.post('/api/non-gst-bills', auth, asyncRoute(async (req, res) => {
  const b = req.body;
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const number = await nextDocument('bill', 'BILL');
    const items = b.items || [];
    const subtotal = items.reduce((sum, i) => sum + Number(i.width || 0) * Number(i.height || 0) * Number(i.quantity || 1) * Number(i.price_per_sft || 0), 0);
    const finalAmount = Number(subtotal + Number(b.additional_charges || 0) - Number(b.discount || 0));
    const [r] = await conn.query(`INSERT INTO non_gst_bills(bill_number,customer_id,bill_date,subtotal,additional_charges,discount,final_amount,status) VALUES(?,?,?,?,?,?,?,?)`,
      [number, b.customer_id, b.bill_date || new Date().toISOString().slice(0, 10), subtotal, b.additional_charges || 0, b.discount || 0, finalAmount, b.status || 'Draft']);
    for (const i of items) {
      const sft = Number(i.width || 0) * Number(i.height || 0) * Number(i.quantity || 1);
      await conn.query(`INSERT INTO non_gst_bill_items(bill_id,description,width,height,quantity,total_sft,price_per_sft,amount) VALUES(?,?,?,?,?,?,?,?)`,
        [r.insertId, i.description, i.width || null, i.height || null, i.quantity || 1, sft, i.price_per_sft || 0, sft * Number(i.price_per_sft || 0)]);
    }
    await conn.commit();
    ok(res, { id: r.insertId, bill_number: number, final_amount: finalAmount }, 'Bill created');
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}));

app.get('/api/delivery-challans', auth, asyncRoute(async (req, res) => {
  const [rows] = await pool.query(`SELECT d.*,c.name customer_name,c.mobile FROM delivery_challans d JOIN customers c ON c.id=d.customer_id ORDER BY d.challan_date DESC`);
  ok(res, rows);
}));
app.post('/api/delivery-challans', auth, asyncRoute(async (req, res) => {
  const d = req.body;
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const number = await nextDocument('challan', d.prefix || 'DC');
    const [r] = await conn.query(`INSERT INTO delivery_challans(challan_number,quotation_id,customer_id,challan_date,buyer_address,delivery_address,vehicle_number,driver_name,driver_contact,transport_details,delivery_notes) VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
      [number, d.quotation_id || null, d.customer_id, d.challan_date || new Date().toISOString().slice(0, 10), d.buyer_address || null, d.delivery_address || null, d.vehicle_number || null, d.driver_name || null, d.driver_contact || null, d.transport_details || null, d.delivery_notes || null]);
    for (const i of d.items || []) {
      await conn.query(`INSERT INTO delivery_challan_items(challan_id,description,quantity,hsn,notes) VALUES(?,?,?,?,?)`,
        [r.insertId, i.description, i.quantity || 1, i.hsn || null, i.notes || null]);
    }
    await conn.commit();
    ok(res, { id: r.insertId, challan_number: number }, 'Delivery challan created');
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}));

app.get('/api/payments', auth, asyncRoute(async (req, res) => {
  const [rows] = await pool.query(`SELECT p.*,c.name customer_name,l.total_amount FROM payments p JOIN customers c ON c.id=p.customer_id JOIN customer_ledgers l ON l.id=p.ledger_id ORDER BY p.payment_date DESC`);
  ok(res, rows);
}));
app.post('/api/customer-ledgers', auth, asyncRoute(async (req, res) => {
  const l = req.body;
  if (!l.customer_id || !l.total_amount) return res.status(400).json({ success: false, message: 'Customer and total amount are required' });
  const [r] = await pool.query(`INSERT INTO customer_ledgers(customer_id,document_type,document_id,total_amount,transaction_date,advance_amount,status) VALUES(?,?,?,?,?,?,?)`,
    [l.customer_id, l.document_type || null, l.document_id || null, l.total_amount, l.transaction_date || new Date().toISOString().slice(0, 10), l.advance_amount || 0, l.status || 'Pending']);
  ok(res, { id: r.insertId }, 'Ledger created');
}));
app.get('/api/customers/:id/ledger', auth, asyncRoute(async (req, res) => {
  const [ledgers] = await pool.query('SELECT * FROM customer_ledgers WHERE customer_id=? ORDER BY transaction_date DESC', [req.params.id]);
  for (const ledger of ledgers) {
    const [payments] = await pool.query('SELECT * FROM payments WHERE ledger_id=? ORDER BY payment_date', [ledger.id]);
    ledger.payments = payments;
    ledger.total_paid = payments.reduce((sum, p) => sum + Number(p.amount), 0);
    ledger.outstanding = Number(ledger.total_amount) - ledger.total_paid;
  }
  ok(res, ledgers);
}));
app.post('/api/payments', auth, asyncRoute(async (req, res) => {
  const p = req.body;
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [ledgers] = await conn.query('SELECT * FROM customer_ledgers WHERE id=? FOR UPDATE', [p.ledger_id]);
    if (!ledgers.length) throw Object.assign(new Error('Ledger not found'), { status: 404 });
    const [paidRows] = await conn.query('SELECT COALESCE(SUM(amount),0) total_paid FROM payments WHERE ledger_id=?', [p.ledger_id]);
    const paid = Number(paidRows[0].total_paid);
    const total = Number(ledgers[0].total_amount);
    const amount = Number(p.amount);
    if (!amount || amount <= 0) throw Object.assign(new Error('Payment amount must be greater than zero'), { status: 400 });
    if (paid + amount > total + 0.001) throw Object.assign(new Error('Payment exceeds outstanding balance'), { status: 400 });
    await conn.query(`INSERT INTO payments(ledger_id,customer_id,payment_date,amount,payment_method,transaction_reference,notes) VALUES(?,?,?,?,?,?,?)`,
      [p.ledger_id, ledgers[0].customer_id, p.payment_date || new Date().toISOString().slice(0, 10), amount, p.payment_method || 'Cash', p.transaction_reference || null, p.notes || null]);
    const remaining = total - paid - amount;
    await conn.query('UPDATE customer_ledgers SET status=? WHERE id=?',
      [remaining <= 0.001 ? 'Fully Paid' : paid + amount > 0 ? 'Partially Paid' : 'Pending', p.ledger_id]);
    await conn.commit();
    ok(res, null, 'Payment recorded');
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}));

app.get('/api/company-settings', auth, asyncRoute(async (req, res) => {
  const [rows] = await pool.query('SELECT * FROM company_settings LIMIT 1');
  ok(res, rows[0] || {});
}));
app.put('/api/company-settings', auth, allow('Administrator'), asyncRoute(async (req, res) => {
  const fields = Object.keys(req.body).filter(k => k !== 'id');
  if (fields.length) await pool.query(`UPDATE company_settings SET ${fields.map(k => `${k}=?`).join(',')} WHERE id=(SELECT id FROM (SELECT id FROM company_settings LIMIT 1) s)`, fields.map(k => req.body[k]));
  ok(res, null, 'Company settings updated');
}));
app.get('/api/bank-details', auth, asyncRoute(async (req, res) => {
  const [rows] = await pool.query('SELECT * FROM bank_details WHERE status="active"');
  ok(res, rows);
}));
app.put('/api/bank-details', auth, allow('Administrator'), asyncRoute(async (req, res) => {
  await pool.query(`UPDATE bank_details SET bank_name=?,account_holder=?,account_number=?,branch_name=?,ifsc_code=? WHERE id=(SELECT id FROM (SELECT id FROM bank_details WHERE status='active' LIMIT 1) b)`,
    [req.body.bank_name || null, req.body.account_holder || null, req.body.account_number || null, req.body.branch_name || null, req.body.ifsc_code || null]);
  ok(res, null, 'Bank details updated');
}));

app.get('/api/reports/dashboard', auth, asyncRoute(async (req, res) => {
  const [[customers]] = await pool.query('SELECT COUNT(*) value FROM customers WHERE status="active"');
  const [[quotations]] = await pool.query('SELECT COUNT(*) value,COALESCE(SUM(final_amount),0) amount FROM quotations');
  const [[gstInvoices]] = await pool.query('SELECT COUNT(*) value,COALESCE(SUM(grand_total),0) amount FROM invoices');
  const [[nonGstBills]] = await pool.query('SELECT COUNT(*) value,COALESCE(SUM(final_amount),0) amount FROM non_gst_bills');
  const [[payments]] = await pool.query('SELECT COALESCE(SUM(amount),0) amount FROM payments');
  const [[ledgers]] = await pool.query('SELECT COALESCE(SUM(total_amount),0) total FROM customer_ledgers');
  const [monthly] = await pool.query(`SELECT DATE_FORMAT(invoice_date,'%Y-%m') month,COALESCE(SUM(grand_total),0) sales FROM invoices GROUP BY month ORDER BY month DESC LIMIT 12`);
  ok(res, {
    customers: Number(customers.value),
    quotations: Number(quotations.value),
    quotationValue: Number(quotations.amount),
    gstInvoices: Number(gstInvoices.value),
    nonGstBills: Number(nonGstBills.value),
    invoices: Number(gstInvoices.value) + Number(nonGstBills.value),
    totalBilled: Number(gstInvoices.amount) + Number(nonGstBills.amount),
    payments: Number(payments.amount),
    pending: Number(ledgers.total) - Number(payments.amount),
    monthlySales: monthly.reverse()
  });
}));
app.get('/api/reports/:type', auth, asyncRoute(async (req, res) => {
  let rows = [];
  if (req.params.type === 'sales') [rows] = await pool.query(`SELECT c.id,c.name,COALESCE(SUM(i.grand_total),0) total FROM customers c LEFT JOIN invoices i ON i.customer_id=c.id GROUP BY c.id,c.name`);
  if (req.params.type === 'collections') [rows] = await pool.query(`SELECT p.*,c.name customer_name FROM payments p JOIN customers c ON c.id=p.customer_id ORDER BY payment_date DESC`);
  if (req.params.type === 'outstanding') [rows] = await pool.query(`SELECT c.id,c.name,c.mobile,COALESCE(SUM(l.total_amount),0) total,COALESCE((SELECT SUM(amount) FROM payments p WHERE p.customer_id=c.id),0) paid FROM customers c LEFT JOIN customer_ledgers l ON l.customer_id=c.id GROUP BY c.id,c.name,c.mobile`);
  ok(res, rows);
}));
app.get('/api/reports/export/csv', auth, asyncRoute(async (req, res) => {
  const [rows] = await pool.query(`SELECT c.name,c.mobile,COALESCE(SUM(l.total_amount),0) total_amount,COALESCE((SELECT SUM(amount) FROM payments p WHERE p.customer_id=c.id),0) paid_amount FROM customers c LEFT JOIN customer_ledgers l ON l.customer_id=c.id GROUP BY c.id,c.name,c.mobile`);
  const csv = stringify(rows, { header: true });
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename="customer-ledger.csv"');
  res.send(csv);
}));

app.get('/api/pdf/:type/:id', auth, asyncRoute(async (req, res) => {
  const { type, id } = req.params;
  let title = 'NOVA TECH Document';
  let number = String(id);
  let customer = 'Customer';
  let items = [];
  let quotation = null;
  let invoice = null;
  let bill = null;
  let challan = null;
  if (type === 'quotation') {
    const [headers] = await pool.query(`SELECT q.*,c.name customer_name FROM quotations q JOIN customers c ON c.id=q.customer_id WHERE q.id=?`, [id]);
    if (headers.length) { quotation = headers[0]; title = 'QUOTATION'; number = quotation.quotation_number; customer = quotation.customer_name; }
    [items] = await pool.query('SELECT * FROM quotation_items WHERE quotation_id=?', [id]);
  } else if (type === 'invoice') {
    const [headers] = await pool.query(`SELECT i.*,c.name customer_name FROM invoices i JOIN customers c ON c.id=i.customer_id WHERE i.id=?`, [id]);
    if (headers.length) { invoice = headers[0]; title = 'GST TAX INVOICE'; number = invoice.invoice_number; customer = invoice.customer_name; }
    [items] = await pool.query('SELECT * FROM invoice_items WHERE invoice_id=?', [id]);
  } else if (type === 'bill') {
    const [headers] = await pool.query(`SELECT b.*,c.name customer_name FROM non_gst_bills b JOIN customers c ON c.id=b.customer_id WHERE b.id=?`, [id]);
    if (headers.length) { bill = headers[0]; title = 'NON-GST BILL'; number = bill.bill_number; customer = bill.customer_name; }
    [items] = await pool.query('SELECT * FROM non_gst_bill_items WHERE bill_id=?', [id]);
  } else if (type === 'challan') {
    const [headers] = await pool.query(`SELECT d.*,c.name customer_name FROM delivery_challans d JOIN customers c ON c.id=d.customer_id WHERE d.id=?`, [id]);
    if (headers.length) { challan = headers[0]; title = 'DELIVERY CHALLAN'; number = challan.challan_number; customer = challan.customer_name; }
    [items] = await pool.query('SELECT * FROM delivery_challan_items WHERE challan_id=?', [id]);
  }
  const doc = new PDFDocument({ margin: 50 });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${type}-${number}.pdf"`);
  doc.pipe(res);
  const drawCompanyName = (left, width, y) => {
    doc.font('Times-Bold').fontSize(20).fillColor('#075985')
      .text('NOVA TECH', left, y, { width, align: 'center' });
  };
  if ((type === 'quotation' && quotation) || (type === 'invoice' && invoice) || (type === 'bill' && bill) || (type === 'challan' && challan)) {
    const documentData = quotation || invoice || bill || challan;
    const isInvoice = type === 'invoice';
    const isBill = type === 'bill';
    const isChallan = type === 'challan';
    const isQuotation = type === 'quotation';
    const documentType = isInvoice ? 'Invoice' : isBill ? 'Bill' : isChallan ? 'Challan' : 'Quotation';
    const left = doc.page.margins.left;
    const contentWidth = doc.page.width - left - doc.page.margins.right;
    const columns = isInvoice
      ? [
          { label: 'No.', ratio: 0.05, align: 'center' },
          { label: 'Description', ratio: 0.19 },
          { label: 'HSN/SAC', ratio: 0.095, align: 'center' },
          { label: 'Qty', ratio: 0.07, align: 'right' },
          { label: 'Rate', ratio: 0.10, align: 'right' },
          { label: 'Taxable Value', ratio: 0.12, align: 'right' },
          { label: 'CGST', ratio: 0.10, align: 'right' },
          { label: 'SGST / IGST', ratio: 0.13, align: 'right' },
          { label: 'Amount', ratio: 0.145, align: 'right' }
        ]
      : (isBill || isQuotation)
        ? [
          { label: 'No.', ratio: 0.05, align: 'center' },
          { label: 'Description', ratio: 0.24 },
          { label: 'Width', ratio: 0.09, align: 'right' },
          { label: 'Height', ratio: 0.09, align: 'right' },
          { label: 'Qty', ratio: 0.07, align: 'right' },
          { label: 'Total SFT', ratio: 0.14, align: 'right' },
          { label: 'Price/SFT', ratio: 0.14, align: 'right' },
          { label: 'Amount', ratio: 0.18, align: 'right' }
        ]
        : [
            { label: 'No.', ratio: 0.06, align: 'center' },
            { label: 'Description', ratio: 0.38 },
            { label: 'HSN', ratio: 0.16, align: 'center' },
            { label: 'Qty', ratio: 0.10, align: 'right' },
            { label: 'Notes', ratio: 0.30 }
          ];
    const widths = columns.map(column => contentWidth * column.ratio);
    const money = value => Number(value || 0).toFixed(2);
    const quantity = value => Number(value || 0).toLocaleString('en-IN', { maximumFractionDigits: 3 });
    let y = 50;

    drawCompanyName(left, contentWidth, y);
    y = doc.y + 8;
    doc.fillColor('#050b10').fontSize(15).text(title, left, y, { width: contentWidth, align: 'center' });
    y = doc.y + 18;
    doc.font('Times-Roman').fontSize(10)
      .text(`${documentType} No: ${number}`, left, y)
      .text(`Customer: ${customer}`, left, doc.y + 4);
    if (documentData.status) doc.text(`Status: ${documentData.status}`, left, doc.y + 4);
    y = doc.y + 14;

    const rowHeight = (values, header = false) => {
      const fontSize = header ? 7 : 8;
      doc.font(header ? 'Times-Bold' : 'Times-Roman').fontSize(fontSize);
      return Math.max(24, ...values.map((value, index) =>
        doc.heightOfString(String(value ?? ''), { width: widths[index] - 8, fontSize })
      )) + 8;
    };
    const drawRow = (values, header = false) => {
      const height = rowHeight(values, header);
      let x = left;
      doc.font(header ? 'Times-Bold' : 'Times-Roman').fontSize(header ? 7 : 8);
      values.forEach((value, index) => {
        const width = widths[index];
        doc.rect(x, y, width, height)
          .fillAndStroke(header ? '#e8eef5' : '#ffffff', '#9aa5b1');
        doc.fillColor('#111827').text(String(value ?? ''), x + 4, y + 4, {
          width: width - 8,
          height: height - 8,
          align: header ? 'center' : (columns[index].align || 'left'),
          lineGap: 1
        });
        x += width;
      });
      y += height;
      return height;
    };
    const drawTableHeader = () => drawRow(columns.map(column => column.label), true);

    doc.font('Times-Bold').fontSize(8);
    drawTableHeader();
    const pageBottom = () => doc.page.height - doc.page.margins.bottom - 90;
    items.forEach((item, index) => {
      const values = isInvoice
        ? [
            String(index + 1),
            item.description || 'Item',
            item.hsn_sac || '-',
            quantity(item.quantity),
            money(item.unit_price),
            money(item.taxable_value),
            money(item.cgst),
            money(invoice.invoice_type === 'inter' ? item.igst : item.sgst),
            money(Number(item.taxable_value || 0) + Number(item.cgst || 0) + Number(item.sgst || 0) + Number(item.igst || 0))
          ]
        : (isBill || isQuotation)
          ? [
            String(index + 1),
            item.description || 'Item',
            quantity(item.width),
            quantity(item.height),
            quantity(item.quantity),
            quantity(item.total_sft),
            money(item.price_per_sft),
            money(item.amount)
          ]
          : [
              String(index + 1),
              item.description || 'Item',
              item.hsn || '-',
              quantity(item.quantity),
              item.notes || '-'
            ];
      const height = rowHeight(values);
      if (y + height > pageBottom()) {
        doc.addPage();
        y = 50;
        doc.font('Times-Bold').fontSize(10).text(`${documentType} ${number} (continued)`, left, y);
        y = doc.y + 12;
        drawTableHeader();
      }
      drawRow(values);
    });

    const taxes = Number((invoice && invoice.cgst) || 0) + Number((invoice && invoice.sgst) || 0) + Number((invoice && invoice.igst) || 0);
    const totals = isInvoice
      ? [
          ['Subtotal', documentData.subtotal],
          ['Additional Charges', documentData.additional_charges],
          ['Discount', -Number(documentData.discount || 0)],
          ['GST', taxes],
          ['Grand Total', documentData.grand_total]
        ]
      : isBill
        ? [
          ['Subtotal', documentData.subtotal],
          ['Additional Charges', documentData.additional_charges],
          ['Discount', -Number(documentData.discount || 0)],
          ['Bill Total', documentData.final_amount]
          ]
        : isQuotation
          ? [
              ['Subtotal', documentData.subtotal],
              ['Additional Charges', documentData.additional_charges],
              ['Discount', -Number(documentData.discount || 0)],
              ...(documentData.gst_enabled ? [['GST', documentData.gst_amount]] : []),
              ['Quotation Total', documentData.final_amount]
            ]
          : [];
    const totalsHeight = 18 * totals.length + 20;
    if (totals.length && y + totalsHeight > doc.page.height - doc.page.margins.bottom) {
      doc.addPage();
      y = 50;
      doc.font('Times-Bold').fontSize(10).text(`${documentType} ${number} - Summary`, left, y);
      y = doc.y + 12;
    }
    const totalsWidth = Math.min(230, contentWidth);
    totals.forEach(([label, amount], index) => {
      const isGrandTotal = index === totals.length - 1;
      const rowY = y;
      doc.rect(left + contentWidth - totalsWidth, rowY, totalsWidth, 20)
        .fillAndStroke(isGrandTotal ? '#e8eef5' : '#ffffff', '#9aa5b1');
      doc.font(isGrandTotal ? 'Times-Bold' : 'Times-Roman').fontSize(9).fillColor('#111827')
        .text(label, left + contentWidth - totalsWidth + 6, rowY + 5, { width: totalsWidth / 2 - 8 })
        .text(`Rs. ${money(amount)}`, left + contentWidth - totalsWidth / 2, rowY + 5, { width: totalsWidth / 2 - 8, align: 'right' });
      y += 20;
    });
    y += 24;
    doc.font('Times-Roman').fontSize(10).text('Authorized Signatory', left, y, { width: contentWidth, align: 'right' });
    doc.moveDown(2).fontSize(9).text('Thank you for your business.', { align: 'center' });
  } else {
    const left = doc.page.margins.left;
    const contentWidth = doc.page.width - left - doc.page.margins.right;
    let y = doc.page.margins.top;
    drawCompanyName(left, contentWidth, y);
    y = doc.y + 8;
    doc.fillColor('#050b10').font('Times-Roman').fontSize(16).text(title, left, y, { width: contentWidth, align: 'center' });
    y = doc.y + 16;
    doc.fontSize(11).text(`Document No: ${number}`, left, y, { width: contentWidth });
    y = doc.y + 4;
    doc.text(`Customer: ${customer}`, left, y, { width: contentWidth });
    y = doc.y + 16;
    items.forEach((item, index) => {
      doc.text(`${index + 1}. ${item.description || 'Item'} - Qty: ${item.quantity || 1} - Amount: Rs. ${item.amount || item.taxable_value || 0}`, left, y, { width: contentWidth });
      y = doc.y + 4;
    });
    doc.font('Times-Roman').text('Authorized Signatory', left, y + 12, { width: contentWidth, align: 'right' });
    doc.text('Thank you for your business.', left, doc.y + 24, { width: contentWidth, align: 'center' });
  }
  doc.end();
}));

app.use((req, res) => res.status(404).json({ success: false, message: `Route ${req.method} ${req.path} not found` }));
app.use((err, req, res, next) => {
  console.error(err);
  res.status(err.status || 500).json({ success: false, message: err.message || 'Internal server error' });
});

const port = process.env.PORT || 5000;

initializeDatabase()
  .then(() => {
    app.listen(port, () => console.log(`NOVA TECH API listening on http://localhost:${port}`));
  })
  .catch(error => {
    console.error('Failed to initialize the database:', error);
    process.exit(1);
  });
