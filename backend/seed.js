require('dotenv').config();
const bcrypt = require('bcryptjs');
const { pool, initializeDatabase } = require('./db');

(async () => {
  await initializeDatabase();
  const adminEmail = process.env.ADMIN_EMAIL || 'admin@novatech.com';
  const adminPassword = process.env.ADMIN_PASSWORD;
  if (!adminPassword) throw new Error('Set ADMIN_PASSWORD in backend/.env before seeding.');

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query(`INSERT IGNORE INTO roles (id,name,description) VALUES
      (1,'Administrator','Complete system access'),
      (2,'Manager','Operations and reporting'),
      (3,'Billing Staff','Customers, calculator and billing')`);
    const password = await bcrypt.hash(adminPassword, 12);
    const [existingAdmin] = await conn.query('SELECT id FROM users WHERE id=1');
    if (existingAdmin.length) {
      await conn.query('UPDATE users SET role_id=1,name=?,email=?,password_hash=? WHERE id=1', ['NOVA TECH', adminEmail, password]);
    } else {
      await conn.query('INSERT INTO users (id,role_id,name,email,password_hash) VALUES (1,1,?,?,?)', ['NOVA TECH', adminEmail, password]);
    }
    await conn.query(`INSERT IGNORE INTO company_settings (id,company_name,address,contact,email,gstin,state,pin_code,standard_divisor,multiplication_rate,default_gst_rate,quotation_prefix,invoice_prefix,challan_prefix,terms,authorized_signatory)
      VALUES (1,'NOVA TECH','Main Road, India','9876543210','info@jentech.com','','Tamil Nadu','600001',19,175,18,'QT','GST','DC','Payment terms are due as agreed.','Authorized Signatory')`);
    await conn.query(`INSERT IGNORE INTO bank_details (id,bank_name,account_holder,account_number,branch_name,ifsc_code) VALUES (1,'Example Bank','NOVA TECH','000000000000','Main Branch','EXAM0000001')`);
    await conn.query(`INSERT IGNORE INTO profiles (id,name,category,weight,weight_per_meter,calculation_factor,status) VALUES
      (1,'Outer Frame','Frame',1.240,1.240,1.240,'active'),
      (2,'Sliding Sash','Sash',1.180,1.180,1.180,'active'),
      (3,'Bead','Bead',0.420,0.420,0.420,'active'),
      (4,'Interlock','Interlock',0.680,0.680,0.680,'active')`);
    await conn.query(`INSERT IGNORE INTO window_models (id,name,category,model_type,shutter_count,status) VALUES
      (1,'2-Shutter Sliding Window','Window','Sliding',2,'active'),
      (2,'3-Shutter Sliding Window','Window','Sliding',3,'active'),
      (3,'4-Shutter Sliding Window','Window','Sliding',4,'active'),
      (4,'UPVC Door','Door','Openable',1,'active')`);
    await conn.query(`INSERT IGNORE INTO additional_charges (id,name,charge_type,amount,status) VALUES
      (1,'Transportation','fixed',1500,'active'),
      (2,'Installation','percentage',5,'active'),
      (3,'Hardware','fixed',2500,'active'),
      (4,'Fabrication','fixed',1000,'active')`);
    await conn.query(`INSERT IGNORE INTO customers (id,name,mobile,email,address,city,state,pin_code,customer_type) VALUES
      (1,'Arun Builders','9876543210','arun@example.com','New Bus Stand','Chennai','Tamil Nadu','600001','Contractor'),
      (2,'Priya Homes','9876501234','priya@example.com','Green Avenue','Coimbatore','Tamil Nadu','641001','Retail')`);
    await conn.commit();
    console.log(`Seed completed. Admin login email: ${adminEmail}`);
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
})()
  .catch(error => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
