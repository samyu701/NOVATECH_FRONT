import { useEffect, useState } from 'react';
import { BrowserRouter, Navigate, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { FiUsers, FiGrid, FiFileText, FiDollarSign, FiTruck, FiSettings, FiLogOut, FiMenu, FiHome, FiTool, FiDatabase, FiBarChart2, FiEye, FiEyeOff } from 'react-icons/fi';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts';
import api from './api';

function Login() {
  const [form, setForm] = useState({ email: 'admin@novatech.com', password: '' });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const navigate = useNavigate();
  const submit = async event => {
    event.preventDefault(); setLoading(true); setError('');
    try {
      const { data } = await api.post('/auth/login', { ...form, email: form.email.trim() });
      localStorage.setItem('jen_token', data.data.token);
      localStorage.setItem('jen_user', JSON.stringify(data.data.user));
      navigate('/');
    } catch (e) {
      setError(e.response?.data?.message || (e.response
        ? 'Unable to sign in. Please check your credentials.'
        : 'Cannot reach the server. Make sure the backend is running.'));
    }
    finally { setLoading(false); }
  };
  return <main className="login-page"><form className="login-card" onSubmit={submit}>
    <div className="brand-mark">NT</div><h1>NOVA TECH</h1><p>UPVC Business Management</p>
    {error && <div className="alert alert-danger py-2">{error}</div>}
    <label htmlFor="login-email">Email Address</label><input id="login-email" className="form-control mb-3" type="email" value={form.email} onChange={e => setForm({...form,email:e.target.value})} required />
    <label htmlFor="login-password">Password</label>
    <div className="password-field mb-4">
      <input id="login-password" className="form-control" type={showPassword ? 'text' : 'password'} value={form.password} onChange={e => setForm({...form,password:e.target.value})} required />
      <button className="password-toggle" type="button" onClick={() => setShowPassword(visible => !visible)} aria-label={showPassword ? 'Hide password' : 'Show password'} aria-pressed={showPassword}>
        {showPassword ? <FiEyeOff /> : <FiEye />}
      </button>
    </div>
    <button className="btn btn-primary w-100" disabled={loading}>{loading ? 'Signing in...' : 'Sign In'}</button>
  </form></main>;
}

function Protected({ children }) { return localStorage.getItem('jen_token') ? children : <Navigate to="/login" replace />; }

const menu = [
  ['/', 'Dashboard', FiHome], ['/customers', 'Customers', FiUsers], ['/calculator', 'UPVC Calculator', FiTool],
  ['/profiles', 'Profiles & Models', FiDatabase], ['/quotations', 'Quotations', FiFileText],
  ['/invoices', 'GST Invoices', FiFileText], ['/bills', 'Non-GST Bills', FiGrid],
  ['/challans', 'Delivery Challans', FiTruck], ['/payments', 'Payments & Ledger', FiDollarSign],
  ['/reports', 'Reports', FiBarChart2], ['/settings', 'Settings', FiSettings]
];

function Layout({ children }) {
  const [open, setOpen] = useState(false);
  const user = JSON.parse(localStorage.getItem('jen_user') || '{}');
  const displayName = user.name === 'JEN TECH Administrator' ? 'NOVA TECH' : user.name || 'Administrator';
  const location = useLocation();
  const currentPage = menu.find(([path]) => path === location.pathname)?.[1] || 'Dashboard';
  const navigate = useNavigate();
  const logout = () => { localStorage.clear(); navigate('/login'); };
  return <div className={`app-shell ${open ? 'sidebar-open' : ''}`}>
    <aside className="sidebar"><div className="sidebar-brand"><span>NT</span><div><strong>NOVA TECH</strong><small>UPVC Systems</small></div></div>
      <nav>{menu.map(([path,label,Icon]) => <NavLink key={path} to={path} end={path === '/'} onClick={() => setOpen(false)}><Icon /><span>{label}</span></NavLink>)}</nav>
      <button className="logout" onClick={logout}><FiLogOut /><span>Logout</span></button>
    </aside>
    <div className="main-area"><header className="topbar"><button className="menu-btn" onClick={() => setOpen(!open)}><FiMenu /></button><div className="topbar-title"><span>Home</span><span className="breadcrumb-separator">/</span><strong>{currentPage}</strong></div>
      <div className="profile"><div className="avatar">{(displayName || 'Admin')[0]}</div><div><strong>{displayName}</strong><small>{user.role || 'Administrator'}</small></div></div>
    </header><main className="content">{children}</main><footer className="app-footer"><span>© {new Date().getFullYear()} NOVA TECH</span><span>UPVC Business Management</span></footer></div>
  </div>;
}

function PageTitle({ title, action }) { return <div className="page-title"><h1>{title}</h1>{action}</div>; }
function Message({ text }) { return text ? <div className="alert alert-info py-2">{text}</div> : null; }

function Dashboard() {
  const [data,setData] = useState(null);
  useEffect(() => { api.get('/reports/dashboard').then(r => setData(r.data.data)).catch(() => setData(null)); }, []);
  if (!data) return <div className="loading">Loading dashboard...</div>;
  const cards = [
    ['Total Customers',data.customers,'blue'],['Quotations',data.quotations,'cyan'],['GST Invoices',data.gstInvoices,'green'],
    ['Non-GST Bills',data.nonGstBills,'orange'],['Total Billed',`₹${Number(data.totalBilled).toLocaleString('en-IN')}`,'purple'],
    ['Payments Received',`₹${Number(data.payments).toLocaleString('en-IN')}`,'teal'],['Pending Payments',`₹${Number(data.pending).toLocaleString('en-IN')}`,'red']
  ];
  return <>
    <PageTitle title="Dashboard" action={<NavLink className="btn btn-primary" to="/quotations">+ New Quotation</NavLink>} />
    <div className="stats-grid">{cards.map(([label,value,color]) => <div className={`stat-card ${color}`} key={label}><span>{label}</span><strong>{value}</strong></div>)}</div>
    <div className="panel-grid"><section className="panel"><h2>Monthly Sales</h2><div className="chart">
      <ResponsiveContainer width="100%" height="100%"><BarChart data={data.monthlySales}><CartesianGrid stroke="rgba(148,163,184,.18)" strokeDasharray="3 3"/><XAxis dataKey="month" tick={{fill:'#94a3b8'}} axisLine={{stroke:'#334155'}} tickLine={{stroke:'#334155'}}/><YAxis tick={{fill:'#94a3b8'}} axisLine={{stroke:'#334155'}} tickLine={{stroke:'#334155'}}/><Tooltip contentStyle={{backgroundColor:'#0b1219',border:'1px solid #1b2b36',color:'#e2e8f0'}} labelStyle={{color:'#f1f5f9'}}/><Bar dataKey="sales" fill="#22d3ee" radius={[5,5,0,0]}/></BarChart></ResponsiveContainer>
    </div></section><section className="panel"><h2>Quick Actions</h2><div className="quick-actions">
      <NavLink to="/customers">Add Customer</NavLink><NavLink to="/calculator">Calculate UPVC</NavLink><NavLink to="/quotations">Create Quotation</NavLink><NavLink to="/invoices">Create Invoice</NavLink><NavLink to="/payments">Record Payment</NavLink>
    </div></section></div>
  </>;
}

function Table({ columns, rows }) {
  return <div className="table-responsive"><table className="table align-middle"><thead><tr>{columns.map(c => <th key={c.key}>{c.label}</th>)}</tr></thead>
    <tbody>{rows.map((row,i) => <tr key={row.id || i}>{columns.map(c => <td key={c.key}>{c.render ? c.render(row) : (row[c.key] ?? '-')}</td>)}</tr>)}</tbody></table></div>;
}

function Customers() {
  const [rows,setRows]=useState([]),[search,setSearch]=useState(''),[message,setMessage]=useState('');
  const [form,setForm]=useState({name:'',mobile:'',email:'',address:'',city:'',state:'',pin_code:'',customer_type:'Retail',gstin:''});
  const load=()=>api.get('/customers',{params:{search}}).then(r=>setRows(r.data.data));
  useEffect(()=>{
    let active=true;
    api.get('/customers',{params:{search}})
      .then(r=>{if(active)setRows(r.data.data)})
      .catch(e=>{if(active)setMessage(e.response?.data?.message||'Unable to load customers')});
    return ()=>{active=false};
  },[search]);
  const submit=async e=>{e.preventDefault();try{await api.post('/customers',form);setMessage('Customer created');setForm({name:'',mobile:'',email:'',address:'',city:'',state:'',pin_code:'',customer_type:'Retail',gstin:''});await load()}catch(e){setMessage(e.response?.data?.message||'Unable to save')}};
  return <>
    <PageTitle title="Customer Management" />
    <div className="panel mb-3"><h2>Add Customer</h2><form className="form-grid" onSubmit={submit}>
      <input className="form-control" placeholder="Customer name" value={form.name} onChange={e=>setForm({...form,name:e.target.value})} required />
      <input className="form-control" placeholder="Mobile number" value={form.mobile} onChange={e=>setForm({...form,mobile:e.target.value})} required />
      <input className="form-control" placeholder="Email" type="email" value={form.email} onChange={e=>setForm({...form,email:e.target.value})}/>
      <input className="form-control" placeholder="City" value={form.city} onChange={e=>setForm({...form,city:e.target.value})}/>
      <input className="form-control" placeholder="State" value={form.state} onChange={e=>setForm({...form,state:e.target.value})}/>
      <input className="form-control" placeholder="PIN Code" value={form.pin_code} onChange={e=>setForm({...form,pin_code:e.target.value})}/>
      <input className="form-control" placeholder="GSTIN" value={form.gstin} onChange={e=>setForm({...form,gstin:e.target.value})}/>
      <select className="form-select" value={form.customer_type} onChange={e=>setForm({...form,customer_type:e.target.value})}><option>Retail</option><option>Contractor</option><option>Dealer</option></select>
      <input className="form-control" placeholder="Address" value={form.address} onChange={e=>setForm({...form,address:e.target.value})}/>
      <button className="btn btn-primary">Save Customer</button>
    </form><Message text={message}/></div>
    <div className="panel"><div className="panel-toolbar"><h2>Customers</h2><input className="form-control search" placeholder="Search name or mobile" value={search} onChange={e=>setSearch(e.target.value)}/></div>
      <Table columns={[{key:'id',label:'ID'},{key:'name',label:'Name'},{key:'mobile',label:'Mobile'},{key:'city',label:'City'},{key:'customer_type',label:'Type'},{key:'status',label:'Status'}]} rows={rows}/>
    </div>
  </>;
}

function Calculator() {
  const [profiles,setProfiles]=useState([]),[models,setModels]=useState([]),[customers,setCustomers]=useState([]),[history,setHistory]=useState([]),[result,setResult]=useState(null),[savedId,setSavedId]=useState(null),[message,setMessage]=useState('');
  const [form,setForm]=useState({customer_id:'',project_name:'',model_id:'',width:'',height:'',quantity:1,shutter_count:2,unit:'ft',profile_id:''});
  const selectedCustomer=customers.find(c=>String(c.id)===String(form.customer_id));
  const loadHistory=()=>api.get('/calculator/history').then(r=>setHistory(r.data.data)).catch(e=>setMessage(e.response?.data?.message||'Unable to load saved calculations'));
  useEffect(()=>{
    api.get('/profiles').then(r=>setProfiles(r.data.data));
    api.get('/window_models').then(r=>setModels(r.data.data));
    api.get('/customers').then(r=>setCustomers(r.data.data)).catch(e=>setMessage(e.response?.data?.message||'Unable to load customers'));
    loadHistory();
  },[]);
  const calculate=async e=>{e.preventDefault();try{const {data}=await api.post('/calculator/calculate',form);setResult(data.data);setSavedId(null);setMessage('')}catch(e){setMessage(e.response?.data?.message||'Calculation failed')}};
  const save=async()=>{try{const {data}=await api.post('/calculator/save',{...form,...result});setSavedId(data.data.id);setMessage('Calculation saved');await loadHistory()}catch(e){setMessage(e.response?.data?.message||'Unable to save')}};
  return <>
    <PageTitle title="UPVC Cost Calculator"/>
    <div className="panel mb-3"><form className="form-grid" onSubmit={calculate}>
      <select className="form-select" value={form.customer_id} onChange={e=>setForm({...form,customer_id:e.target.value})}><option value="">Select customer (optional)</option>{customers.map(c=><option key={c.id} value={c.id}>{c.name} - {c.mobile}</option>)}</select>
      <input className="form-control" placeholder="Project name" value={form.project_name} onChange={e=>setForm({...form,project_name:e.target.value})}/>
      <select className="form-select" value={form.model_id} onChange={e=>{const m=models.find(x=>x.id===Number(e.target.value));setForm({...form,model_id:e.target.value,shutter_count:m?.shutter_count||2})}}><option value="">Select window model</option>{models.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select>
      <select className="form-select" value={form.profile_id} onChange={e=>setForm({...form,profile_id:e.target.value})}><option value="">Select profile</option>{profiles.map(p=><option key={p.id} value={p.id}>{p.name} ({p.weight} kg)</option>)}</select>
      <input className="form-control" type="number" step="0.01" placeholder="Width" value={form.width} onChange={e=>setForm({...form,width:e.target.value})} required/>
      <input className="form-control" type="number" step="0.01" placeholder="Height" value={form.height} onChange={e=>setForm({...form,height:e.target.value})} required/>
      <input className="form-control" type="number" min="1" placeholder="Quantity" value={form.quantity} onChange={e=>setForm({...form,quantity:Number(e.target.value)})}/>
      <select className="form-select" value={form.shutter_count} onChange={e=>setForm({...form,shutter_count:Number(e.target.value)})}><option value="2">2 Shutters</option><option value="3">3 Shutters</option><option value="4">4 Shutters</option></select>
      <button className="btn btn-primary">Calculate</button><button type="button" className="btn btn-outline-secondary" onClick={()=>{setForm({customer_id:'',project_name:'',model_id:'',width:'',height:'',quantity:1,shutter_count:2,unit:'ft',profile_id:''});setResult(null);setSavedId(null);setMessage('')}}>Reset</button>
    </form><Message text={message}/></div>
    {result && <div className="panel"><div className="calculation-header"><h2>Calculation Result</h2><strong>₹{Number(result.final_cost).toLocaleString('en-IN')}</strong></div>
      <Table columns={[{key:'component_name',label:'Component'},{key:'running_feet',label:'Running Feet'},{key:'profile_weight',label:'Weight (kg)'},{key:'profile_factor',label:'Factor'},{key:'component_value',label:'Component Value'},{key:'component_cost',label:'Cost',render:r=>`₹${Number(r.component_cost).toFixed(2)}`}]} rows={result.components}/>
      <button className="btn btn-success mt-3" onClick={save}>Save Calculation</button>
      {savedId&&<Message text={`Calculation #${savedId} saved successfully`}/>}
      {selectedCustomer&&<div className="panel mt-3"><h2>Customer Details</h2><div className="form-grid">
        <div><small>Customer</small><div>{selectedCustomer.name}</div></div>
        <div><small>Mobile</small><div>{selectedCustomer.mobile||'-'}</div></div>
        <div><small>Email</small><div>{selectedCustomer.email||'-'}</div></div>
        <div><small>Address</small><div>{[selectedCustomer.address,selectedCustomer.city,selectedCustomer.state,selectedCustomer.pin_code].filter(Boolean).join(', ')||'-'}</div></div>
        <div><small>GSTIN</small><div>{selectedCustomer.gstin||'-'}</div></div>
      </div></div>}
    </div>}
    <div className="panel mt-3"><h2>Saved Calculations</h2>{history.length?<Table columns={[
      {key:'id',label:'ID'},
      {key:'customer_name',label:'Customer'},
      {key:'customer_mobile',label:'Mobile'},
      {key:'customer_email',label:'Email'},
      {key:'customer_address',label:'Address',render:r=>[r.customer_address,r.customer_city,r.customer_state,r.customer_pin_code].filter(Boolean).join(', ')||'-'},
      {key:'customer_gstin',label:'GSTIN'},
      {key:'project_name',label:'Project'},
      {key:'model_name',label:'Model'},
      {key:'width',label:'Size',render:r=>`${r.width||'-'} x ${r.height||'-'} ${r.unit||''}`},
      {key:'quantity',label:'Qty'},
      {key:'final_cost',label:'Total',render:r=>`₹${Number(r.final_cost||0).toLocaleString('en-IN')}`}
    ]} rows={history}/>:<p className="mb-0">No saved calculations yet.</p>}</div>
  </>;
}

function Masters() {
  const [tab,setTab]=useState('profiles'),[rows,setRows]=useState([]),[form,setForm]=useState({name:'',category:'',weight:'',status:'active'}),[message,setMessage]=useState('');
  const endpoints={profiles:'/profiles',models:'/window_models',charges:'/additional_charges'};
  const load=()=>api.get(endpoints[tab]).then(r=>setRows(r.data.data));
  useEffect(()=>{load().catch(e=>setMessage(e.response?.data?.message||'Unable to load data'))},[tab]);
  const submit=async e=>{e.preventDefault();const payload=tab==='models'?{name:form.name,category:form.category,model_type:form.category,shutter_count:Number(form.weight)||2,status:form.status}:tab==='charges'?{name:form.name,charge_type:'fixed',amount:Number(form.weight)||0,status:form.status}:form;try{await api.post(endpoints[tab],payload);setForm({name:'',category:'',weight:'',status:'active'});await load();setMessage('Saved')}catch(e){setMessage(e.response?.data?.message||'Unable to save')}};
  return <><PageTitle title="Profiles, Models & Additional Charges"/><div className="tab-bar"><button className={tab==='profiles'?'active':''} onClick={()=>setTab('profiles')}>Profiles</button><button className={tab==='models'?'active':''} onClick={()=>setTab('models')}>Window Models</button><button className={tab==='charges'?'active':''} onClick={()=>setTab('charges')}>Additional Charges</button></div>
    <div className="panel mb-3"><form className="form-grid" onSubmit={submit}><input className="form-control" placeholder="Name" value={form.name} onChange={e=>setForm({...form,name:e.target.value})} required/><input className="form-control" placeholder={tab==='profiles'?'Weight (kg)':tab==='models'?'Shutter Count':'Amount'} value={form.weight} onChange={e=>setForm({...form,weight:e.target.value})}/><input className="form-control" placeholder="Category / Type" value={form.category} onChange={e=>setForm({...form,category:e.target.value})}/><select className="form-select" value={form.status} onChange={e=>setForm({...form,status:e.target.value})}><option value="active">Active</option><option value="inactive">Inactive</option></select><button className="btn btn-primary">Add</button></form><Message text={message}/></div>
    <div className="panel"><Table columns={[{key:'id',label:'ID'},{key:'name',label:'Name'},{key:'category',label:'Category'},{key:'status',label:'Status'}]} rows={rows}/></div>
  </>;
}

function DocumentPage({ kind }) {
  const config={
    quotations:{title:'Quotation Management',endpoint:'/quotations',number:'quotation_number'},
    invoices:{title:'GST Invoice Management',endpoint:'/invoices',number:'invoice_number'},
    bills:{title:'Non-GST Bill Management',endpoint:'/non-gst-bills',number:'bill_number'},
    challans:{title:'Delivery Challan Management',endpoint:'/delivery-challans',number:'challan_number'}
  }[kind];
  const [rows,setRows]=useState([]),[customers,setCustomers]=useState([]),[message,setMessage]=useState('');
  const [form,setForm]=useState({customer_id:'',status:'Draft',gst_enabled:true,gst_rate:18,additional_charges:0,discount:0,description:'UPVC Window',width:'',height:'',quantity:1,price_per_sft:'',taxable_value:'',unit_price:''});
  const load=()=>api.get(config.endpoint).then(r=>setRows(r.data.data));
  useEffect(()=>{load();api.get('/customers').then(r=>setCustomers(r.data.data))},[kind]);
  const openPdf=async id=>{
    const pdfWindow=window.open('','_blank');
    if(!pdfWindow){setMessage('Please allow pop-ups to open the PDF');return}
    try{
      const response=await api.get(`/pdf/${kind==='bills'?'bill':kind==='challans'?'challan':kind==='invoices'?'invoice':'quotation'}/${id}`,{responseType:'blob'});
      const pdfUrl=URL.createObjectURL(response.data);
      pdfWindow.location.href=pdfUrl;
      window.setTimeout(()=>URL.revokeObjectURL(pdfUrl),60000);
    }catch(e){
      pdfWindow.close();
      setMessage(e.response?.data?.message||'Unable to open PDF');
    }
  };
  const submit=async e=>{
    e.preventDefault();
    try{
      const item=kind==='invoices'?{description:form.description,hsn_sac:'7610',quantity:Number(form.quantity),unit_price:Number(form.unit_price),taxable_value:Number(form.quantity)*Number(form.unit_price)}:{description:form.description,width:Number(form.width),height:Number(form.height),quantity:Number(form.quantity),price_per_sft:Number(form.price_per_sft)};
      await api.post(config.endpoint,{...form,items:[item]});setMessage(`${kind==='bills'?'Bill':'Document'} created`);load();
    }catch(e){setMessage(e.response?.data?.message||'Unable to create document')}
  };
  return <><PageTitle title={config.title}/><div className="panel mb-3"><h2>Create Document</h2><form className="form-grid" onSubmit={submit}>
    <select className="form-select" value={form.customer_id} onChange={e=>setForm({...form,customer_id:e.target.value})} required><option value="">Select customer</option>{customers.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select>
    <input className="form-control" placeholder="Item description" value={form.description} onChange={e=>setForm({...form,description:e.target.value})}/>
    {kind==='invoices'?<><input className="form-control" type="number" placeholder="Unit price" value={form.unit_price} onChange={e=>setForm({...form,unit_price:e.target.value})}/><select className="form-select" value={form.status} onChange={e=>setForm({...form,status:e.target.value})}><option>Draft</option><option>Issued</option><option>Paid</option></select></>:<><input className="form-control" type="number" placeholder="Width" value={form.width} onChange={e=>setForm({...form,width:e.target.value})}/><input className="form-control" type="number" placeholder="Height" value={form.height} onChange={e=>setForm({...form,height:e.target.value})}/><input className="form-control" type="number" placeholder="Price per SFT" value={form.price_per_sft} onChange={e=>setForm({...form,price_per_sft:e.target.value})}/></>}
    <input className="form-control" type="number" min="1" placeholder="Quantity" value={form.quantity} onChange={e=>setForm({...form,quantity:Number(e.target.value)})}/>
    {kind==='quotations'&&<><input className="form-control" type="number" placeholder="Additional charges" value={form.additional_charges} onChange={e=>setForm({...form,additional_charges:e.target.value})}/><input className="form-control" type="number" placeholder="Discount" value={form.discount} onChange={e=>setForm({...form,discount:e.target.value})}/><select className="form-select" value={form.status} onChange={e=>setForm({...form,status:e.target.value})}><option>Draft</option><option>Sent</option><option>Approved</option><option>Rejected</option><option>Pending</option></select></>}
    <button className="btn btn-primary">Create</button>
  </form><Message text={message}/></div>
  <div className="panel"><h2>Document History</h2><Table columns={[{key:config.number,label:'Document No'},{key:'customer_name',label:'Customer'},{key:'status',label:'Status'},{key:'final_amount',label:'Amount',render:r=>`₹${Number(r.final_amount||r.grand_total||0).toLocaleString('en-IN')}`},{key:'id',label:'PDF',render:r=><button className="btn btn-sm btn-outline-primary" onClick={()=>openPdf(r.id)}>Open PDF</button>}]} rows={rows}/></div></>;
}

function Payments() {
  const [ledgers,setLedgers]=useState([]),[customers,setCustomers]=useState([]),[payments,setPayments]=useState([]),[message,setMessage]=useState('');
  const [ledgerForm,setLedgerForm]=useState({customer_id:'',total_amount:'',advance_amount:'',transaction_date:new Date().toISOString().slice(0,10)});
  const [paymentForm,setPaymentForm]=useState({ledger_id:'',amount:'',payment_method:'Cash',payment_date:new Date().toISOString().slice(0,10),transaction_reference:'',notes:''});
  const load=()=>{api.get('/payments').then(r=>setPayments(r.data.data));api.get('/customers').then(r=>setCustomers(r.data.data));api.get('/customers').then(async r=>{const all=[];for(const c of r.data.data){const l=await api.get(`/customers/${c.id}/ledger`);all.push(...l.data.data)}setLedgers(all)})};
  useEffect(load,[]);
  const createLedger=async e=>{e.preventDefault();try{await api.post('/customer-ledgers',ledgerForm);setMessage('Ledger created');load()}catch(e){setMessage(e.response?.data?.message||'Unable to create ledger')}};
  const createPayment=async e=>{e.preventDefault();try{await api.post('/payments',paymentForm);setMessage('Payment recorded');load()}catch(e){setMessage(e.response?.data?.message||'Unable to record payment')}};
  return <><PageTitle title="Payments & Customer Ledger"/>
    <div className="panel-grid mb-3"><section className="panel"><h2>Create Ledger</h2><form className="form-grid" onSubmit={createLedger}><select className="form-select" value={ledgerForm.customer_id} onChange={e=>setLedgerForm({...ledgerForm,customer_id:e.target.value})}><option value="">Customer</option>{customers.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select><input className="form-control" type="number" placeholder="Total amount" value={ledgerForm.total_amount} onChange={e=>setLedgerForm({...ledgerForm,total_amount:e.target.value})}/><input className="form-control" type="number" placeholder="Advance amount" value={ledgerForm.advance_amount} onChange={e=>setLedgerForm({...ledgerForm,advance_amount:e.target.value})}/><input className="form-control" type="date" value={ledgerForm.transaction_date} onChange={e=>setLedgerForm({...ledgerForm,transaction_date:e.target.value})}/><button className="btn btn-primary">Create Ledger</button></form></section>
    <section className="panel"><h2>Record Payment</h2><form className="form-grid" onSubmit={createPayment}><select className="form-select" value={paymentForm.ledger_id} onChange={e=>setPaymentForm({...paymentForm,ledger_id:e.target.value})}><option value="">Select ledger</option>{ledgers.map(l=><option key={l.id} value={l.id}>Ledger #{l.id} - ₹{l.outstanding ?? l.total_amount}</option>)}</select><input className="form-control" type="number" placeholder="Amount" value={paymentForm.amount} onChange={e=>setPaymentForm({...paymentForm,amount:e.target.value})}/><select className="form-select" value={paymentForm.payment_method} onChange={e=>setPaymentForm({...paymentForm,payment_method:e.target.value})}><option>Cash</option><option>UPI</option><option>Bank Transfer</option><option>Cheque</option><option>Other</option></select><input className="form-control" type="date" value={paymentForm.payment_date} onChange={e=>setPaymentForm({...paymentForm,payment_date:e.target.value})}/><input className="form-control" placeholder="Reference" value={paymentForm.transaction_reference} onChange={e=>setPaymentForm({...paymentForm,transaction_reference:e.target.value})}/><button className="btn btn-success">Record Payment</button></form></section></div><Message text={message}/>
    <div className="panel"><h2>Payment History</h2><Table columns={[{key:'customer_name',label:'Customer'},{key:'payment_date',label:'Date'},{key:'amount',label:'Amount',render:r=>`₹${Number(r.amount).toLocaleString('en-IN')}`},{key:'payment_method',label:'Method'},{key:'transaction_reference',label:'Reference'}]} rows={payments}/></div>
  </>;
}

function Reports() {
  const [rows,setRows]=useState([]),[type,setType]=useState('outstanding'),[message,setMessage]=useState('');
  useEffect(()=>{api.get(`/reports/${type}`).then(r=>setRows(r.data.data)).catch(e=>setMessage(e.response?.data?.message||'Unable to load report'))},[type]);
  const exportCsv=async()=>{
    setMessage('');
    try{
      const {data}=await api.get('/reports/export/csv',{responseType:'blob'});
      const url=URL.createObjectURL(data);
      const link=document.createElement('a');
      link.href=url;
      link.download='customer-ledger.csv';
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(()=>URL.revokeObjectURL(url),60000);
    }catch(e){
      setMessage(e.response?.data?.message||'Unable to export CSV');
    }
  };
  return <><PageTitle title="Business Reports" action={<button className="btn btn-outline-primary" onClick={exportCsv}>Export CSV</button>}/><div className="tab-bar"><button className={type==='outstanding'?'active':''} onClick={()=>setType('outstanding')}>Outstanding</button><button className={type==='collections'?'active':''} onClick={()=>setType('collections')}>Collections</button><button className={type==='sales'?'active':''} onClick={()=>setType('sales')}>Sales</button></div><Message text={message}/><div className="panel"><Table columns={[{key:'name',label:'Name'},{key:'customer_name',label:'Customer'},{key:'total',label:'Total',render:r=>`₹${Number(r.total||0).toLocaleString('en-IN')}`},{key:'paid',label:'Paid',render:r=>`₹${Number(r.paid||0).toLocaleString('en-IN')}`},{key:'amount',label:'Amount',render:r=>r.amount==null?'':`₹${Number(r.amount).toLocaleString('en-IN')}`}]} rows={rows}/></div></>;
}

function Settings() {
  const [settings,setSettings]=useState({company_name:'',address:'',contact:'',email:'',gstin:'',state:'',pin_code:'',standard_divisor:19,multiplication_rate:175,default_gst_rate:18,quotation_prefix:'QT',invoice_prefix:'GST',challan_prefix:'DC',terms:'',authorized_signatory:''});
  const [bank,setBank]=useState({bank_name:'',account_holder:'',account_number:'',branch_name:'',ifsc_code:''}),[message,setMessage]=useState('');
  useEffect(()=>{api.get('/company-settings').then(r=>setSettings(s=>({...s,...r.data.data})));api.get('/bank-details').then(r=>setBank(r.data.data[0]||bank))},[]);
  const save=async e=>{e.preventDefault();try{await api.put('/company-settings',settings);await api.put('/bank-details',bank);setMessage('Settings saved')}catch(e){setMessage(e.response?.data?.message||'Unable to save settings')}};
  return <><PageTitle title="Company & Calculation Settings"/><div className="panel"><form className="form-grid" onSubmit={save}>
    {[
      ['company_name','Company name'],['address','Business address'],['contact','Contact number'],['email','Email'],['gstin','GSTIN'],['state','State'],['pin_code','PIN code'],
      ['standard_divisor','Standard divisor'],['multiplication_rate','Multiplication rate'],['default_gst_rate','Default GST rate'],['quotation_prefix','Quotation prefix'],['invoice_prefix','Invoice prefix'],['challan_prefix','Challan prefix'],['authorized_signatory','Authorized signatory']
    ].map(([key,label])=><input key={key} className="form-control" placeholder={label} value={settings[key]??''} onChange={e=>setSettings({...settings,[key]:e.target.value})}/>)}
    {[
      ['bank_name','Bank name'],['account_holder','Account holder'],['account_number','Account number'],['branch_name','Branch name'],['ifsc_code','IFSC code']
    ].map(([key,label])=><input key={key} className="form-control" placeholder={label} value={bank[key]??''} onChange={e=>setBank({...bank,[key]:e.target.value})}/>)}
    <textarea className="form-control full" placeholder="Terms and conditions" value={settings.terms||''} onChange={e=>setSettings({...settings,terms:e.target.value})}/>
    <button className="btn btn-primary">Save Settings</button>
  </form><Message text={message}/></div></>;
}

export default function App() {
  return <BrowserRouter><Routes>
    <Route path="/login" element={<Login/>}/>
    <Route path="*" element={<Protected><Layout><Routes>
      <Route path="/" element={<Dashboard/>}/><Route path="/customers" element={<Customers/>}/><Route path="/calculator" element={<Calculator/>}/>
      <Route path="/profiles" element={<Masters/>}/><Route path="/quotations" element={<DocumentPage kind="quotations"/>}/><Route path="/invoices" element={<DocumentPage kind="invoices"/>}/>
      <Route path="/bills" element={<DocumentPage kind="bills"/>}/><Route path="/challans" element={<DocumentPage kind="challans"/>}/><Route path="/payments" element={<Payments/>}/>
      <Route path="/reports" element={<Reports/>}/><Route path="/settings" element={<Settings/>}/><Route path="*" element={<Navigate to="/" replace/>}/>
    </Routes></Layout></Protected>}/>
  </Routes></BrowserRouter>;
}
