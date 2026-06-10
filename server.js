require('dotenv').config();
const express = require('express');
const cors = require('cors');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcrypt');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const axios = require('axios');
const db = require('./database');

const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'seictech_secret_key_change_me_production';

// Configuração do Multer para upload de logo da empresa
const uploadsDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadsDir),
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    const ext = path.extname(file.originalname);
    cb(null, 'logo-' + uniqueSuffix + ext);
  }
});
const upload = multer({
  storage,
  limits: { fileSize: 2 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowed = /jpeg|jpg|png|gif/;
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, allowed.test(ext));
  }
});

// Configuração para backup
const backupDir = path.join(__dirname, 'backups');
if (!fs.existsSync(backupDir)) fs.mkdirSync(backupDir);
const backupUpload = multer({ dest: backupDir });

app.use(cors());
app.use(express.json());
app.use('/uploads', express.static(uploadsDir));

// Middleware de autenticação
function authenticateToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];
  if (!token) return res.sendStatus(401);
  jwt.verify(token, JWT_SECRET, (err, user) => {
    if (err) return res.sendStatus(403);
    req.user = user;
    next();
  });
}

// Middleware de verificação de licença e obtenção do company_id
function checkLicense(req, res, next) {
  if (req.user.type === 'super_admin') return next();
  const userId = req.user.id;
  db.get(
    `SELECT c.id as company_id, c.status, l.end_date 
     FROM user_companies uc
     JOIN companies c ON uc.company_id = c.id
     LEFT JOIN company_licenses l ON c.id = l.company_id AND l.end_date >= date('now')
     WHERE uc.user_id = ? 
     ORDER BY l.end_date DESC LIMIT 1`,
    [userId],
    (err, company) => {
      if (err) return res.status(500).json({ error: err.message });
      if (!company) return res.status(403).json({ error: 'Usuário não vinculado a nenhuma empresa.' });
      if (company.status !== 'active') return res.status(403).json({ error: 'Empresa bloqueada ou expirada.' });
      if (!company.end_date) return res.status(403).json({ error: 'Licença expirada ou não encontrada.' });
      req.companyId = company.company_id;
      next();
    }
  );
}

function superAdminOnly(req, res, next) {
  if (req.user.type !== 'super_admin') return res.sendStatus(403);
  next();
}

function adminOnly(req, res, next) {
  if (req.user.type !== 'admin' && req.user.type !== 'super_admin') return res.sendStatus(403);
  next();
}

// -------------------- LOGIN --------------------
app.post('/api/login', (req, res) => {
  const { email, password } = req.body;
  db.get(`SELECT * FROM users WHERE email = ? AND active = 1`, [email], async (err, user) => {
    if (err) return res.status(500).json({ error: err.message });
    if (!user) return res.status(401).json({ error: 'Credenciais inválidas' });
    const match = await bcrypt.compare(password, user.password);
    if (!match) return res.status(401).json({ error: 'Credenciais inválidas' });
    const token = jwt.sign(
      { id: user.id, email: user.email, name: user.name, type: user.type },
      JWT_SECRET,
      { expiresIn: '24h' }
    );
    res.json({ token, user: { id: user.id, name: user.name, email: user.email, type: user.type } });
  });
});

// -------------------- CONFIG GERAIS --------------------
app.get('/api/config', authenticateToken, (req, res) => {
  db.get(`SELECT * FROM config WHERE id = 1`, (err, row) => res.json(row || {}));
});
app.post('/api/config', authenticateToken, (req, res) => {
  const { professional_of_month_enabled } = req.body;
  db.run(`UPDATE config SET professional_of_month_enabled = ? WHERE id = 1`, [professional_of_month_enabled ? 1 : 0], err => res.json({ success: !err }));
});

// -------------------- CONFIGURAÇÕES DA EMPRESA --------------------
app.get('/api/company-config', authenticateToken, checkLicense, (req, res) => {
  if (!req.companyId) return res.status(400).json({ error: 'Empresa não identificada' });
  db.get(`SELECT * FROM company_settings WHERE company_id = ?`, [req.companyId], (err, row) => res.json(row || {}));
});
app.post('/api/company-config', authenticateToken, checkLicense, (req, res) => {
  if (!req.companyId) return res.status(400).json({ error: 'Empresa não identificada' });
  const { nome_fantasia, razao_social, cnpj_cpf, cep, logradouro, numero, complemento, bairro, cidade, estado } = req.body;
  db.get(`SELECT id FROM company_settings WHERE company_id = ?`, [req.companyId], (err, row) => {
    if (row) {
      db.run(`UPDATE company_settings SET nome_fantasia=?, razao_social=?, cnpj_cpf=?, cep=?, logradouro=?, numero=?, complemento=?, bairro=?, cidade=?, estado=?, updated_at=CURRENT_TIMESTAMP WHERE company_id=?`,
        [nome_fantasia, razao_social, cnpj_cpf, cep, logradouro, numero, complemento, bairro, cidade, estado, req.companyId], err => res.json({ success: !err }));
    } else {
      db.run(`INSERT INTO company_settings (company_id, nome_fantasia, razao_social, cnpj_cpf, cep, logradouro, numero, complemento, bairro, cidade, estado) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
        [req.companyId, nome_fantasia, razao_social, cnpj_cpf, cep, logradouro, numero, complemento, bairro, cidade, estado], err => res.json({ success: !err }));
    }
  });
});
app.post('/api/company-config/logo', authenticateToken, checkLicense, upload.single('logo'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Nenhum arquivo' });
  if (!req.companyId) return res.status(400).json({ error: 'Empresa não identificada' });
  const logoUrl = `/uploads/${req.file.filename}`;
  db.get(`SELECT id FROM company_settings WHERE company_id = ?`, [req.companyId], (err, row) => {
    if (row) {
      db.run(`UPDATE company_settings SET logo_url = ?, updated_at = CURRENT_TIMESTAMP WHERE company_id = ?`, [logoUrl, req.companyId], err => res.json({ success: !err, logo_url: logoUrl }));
    } else {
      db.run(`INSERT INTO company_settings (company_id, logo_url) VALUES (?, ?)`, [req.companyId, logoUrl], err => res.json({ success: !err, logo_url: logoUrl }));
    }
  });
});
app.get('/api/cep/:cep', async (req, res) => {
  try {
    const response = await axios.get(`https://viacep.com.br/ws/${req.params.cep}/json/`);
    if (response.data.erro) return res.status(404).json({ error: 'CEP não encontrado' });
    res.json(response.data);
  } catch { res.status(500).json({ error: 'Erro ao buscar CEP' }); }
});

// -------------------- CLIENTES --------------------
app.get('/api/clients', authenticateToken, checkLicense, (req, res) => {
  const { name, phone } = req.query;
  let query = `SELECT * FROM clients WHERE company_id = ?`;
  const params = [req.companyId];
  if (name) { query += ` AND name LIKE ?`; params.push(`%${name}%`); }
  if (phone) { query += ` AND phone LIKE ?`; params.push(`%${phone}%`); }
  query += ` ORDER BY name`;
  db.all(query, params, (err, rows) => res.json(rows));
});
app.post('/api/clients', authenticateToken, checkLicense, (req, res) => {
  const { name, phone, email, address, gender, birth_date } = req.body;
  db.run(`INSERT INTO clients (company_id, name, phone, email, address, gender, birth_date) VALUES (?,?,?,?,?,?,?)`,
    [req.companyId, name, phone, email, address, gender, birth_date], function(err) { res.json({ id: this.lastID }); });
});
app.put('/api/clients/:id', authenticateToken, checkLicense, (req, res) => {
  const { name, phone, email, address, gender, birth_date } = req.body;
  db.run(`UPDATE clients SET name=?, phone=?, email=?, address=?, gender=?, birth_date=? WHERE id=? AND company_id=?`,
    [name, phone, email, address, gender, birth_date, req.params.id, req.companyId], err => res.json({ success: !err }));
});
app.delete('/api/clients/:id', authenticateToken, checkLicense, (req, res) => {
  db.run(`DELETE FROM clients WHERE id = ? AND company_id = ?`, [req.params.id, req.companyId], err => res.json({ success: !err }));
});

// -------------------- SERVIÇOS --------------------
app.get('/api/services', authenticateToken, checkLicense, (req, res) => {
  db.all(`SELECT * FROM services WHERE company_id = ? AND active = 1 ORDER BY name`, [req.companyId], (err, rows) => res.json(rows));
});
app.post('/api/services', authenticateToken, checkLicense, (req, res) => {
  const { name, price, duration } = req.body;
  db.run(`INSERT INTO services (company_id, name, price, duration) VALUES (?,?,?,?)`,
    [req.companyId, name, price, duration||30], function(err) { res.json({ id: this.lastID }); });
});

// -------------------- USUÁRIOS --------------------
app.get('/api/users', authenticateToken, checkLicense, (req, res) => {
  db.all(`SELECT u.id, u.name, u.email, u.type, u.commission_value FROM users u JOIN user_companies uc ON u.id = uc.user_id WHERE uc.company_id = ? AND u.active = 1`, [req.companyId], (err, rows) => res.json(rows));
});
app.post('/api/users', authenticateToken, checkLicense, async (req, res) => {
  const { name, email, password, type, commission_value } = req.body;
  if (!name || !email || !password) return res.status(400).json({ error: 'Campos obrigatórios' });
  const hashed = await bcrypt.hash(password, 10);
  db.run(`INSERT INTO users (name, email, password, type, commission_value) VALUES (?,?,?,?,?)`,
    [name, email, hashed, type||'professional', commission_value||0], function(err) {
      if (err) return res.status(500).json({ error: err.message });
      const userId = this.lastID;
      db.run(`INSERT INTO user_companies (user_id, company_id) VALUES (?,?)`, [userId, req.companyId]);
      res.json({ id: userId });
    });
});

// -------------------- PRODUTOS --------------------
app.get('/api/products', authenticateToken, checkLicense, (req, res) => {
  db.all(`SELECT * FROM products WHERE company_id = ?`, [req.companyId], (err, rows) => res.json(rows));
});
app.post('/api/products', authenticateToken, checkLicense, (req, res) => {
  const { name, price, stock_quantity } = req.body;
  db.run(`INSERT INTO products (company_id, name, price, stock_quantity) VALUES (?,?,?,?)`,
    [req.companyId, name, price, stock_quantity], function(err) { res.json({ id: this.lastID }); });
});
app.post('/api/stock-movement', authenticateToken, checkLicense, (req, res) => {
  const { product_id, quantity, type, reason } = req.body;
  db.get(`SELECT id FROM products WHERE id = ? AND company_id = ?`, [product_id, req.companyId], (err, prod) => {
    if (!prod) return res.status(404).json({ error: 'Produto não encontrado' });
    db.run(`INSERT INTO stock_movements (product_id, quantity, type, reason) VALUES (?,?,?,?)`, [product_id, quantity, type, reason], function(err) {
      const sign = type === 'in' ? '+' : '-';
      db.run(`UPDATE products SET stock_quantity = stock_quantity ${sign} ? WHERE id = ?`, [quantity, product_id]);
      res.json({ success: !err });
    });
  });
});

// -------------------- COMANDAS --------------------
app.get('/api/comandas', authenticateToken, checkLicense, (req, res) => {
  const { status, start_date, end_date, professional_id, client_id } = req.query;
  let query = `SELECT c.*, cl.name as client_name, u.name as professional_name, (SELECT SUM(total_price) FROM comanda_items WHERE comanda_id = c.id) as total_amount, c.final_amount FROM comandas c LEFT JOIN clients cl ON c.client_id = cl.id LEFT JOIN users u ON c.professional_id = u.id WHERE c.company_id = ?`;
  const params = [req.companyId];
  if (status) { query += status==='open' ? ` AND (c.status = 'open' OR c.status = 'pending')` : ` AND c.status = ?`; if(status!=='open') params.push(status); }
  if (start_date && end_date) { query += ` AND DATE(c.payment_date) BETWEEN ? AND ?`; params.push(start_date, end_date); }
  if (professional_id) { query += ` AND c.professional_id = ?`; params.push(professional_id); }
  if (client_id) { query += ` AND c.client_id = ?`; params.push(client_id); }
  query += ` ORDER BY c.created_at DESC`;
  db.all(query, params, (err, rows) => {
    rows?.forEach(r => r.final_amount = r.final_amount || r.total_amount || 0);
    res.json(rows);
  });
});
app.get('/api/comandas/total', authenticateToken, checkLicense, (req, res) => {
  const { start_date, end_date, professional_id, client_id } = req.query;
  let query = `SELECT COALESCE(SUM(c.final_amount),0) as total FROM comandas c WHERE c.company_id = ? AND c.status = 'paid'`;
  const params = [req.companyId];
  if (start_date && end_date) { query += ` AND DATE(c.payment_date) BETWEEN ? AND ?`; params.push(start_date, end_date); }
  if (professional_id) { query += ` AND c.professional_id = ?`; params.push(professional_id); }
  if (client_id) { query += ` AND c.client_id = ?`; params.push(client_id); }
  db.get(query, params, (err, row) => res.json({ total: row?.total || 0 }));
});
app.get('/api/comandas/:id', authenticateToken, checkLicense, (req, res) => {
  db.get(`SELECT c.*, cl.name as client_name, u.name as professional_name FROM comandas c LEFT JOIN clients cl ON c.client_id = cl.id LEFT JOIN users u ON c.professional_id = u.id WHERE c.id = ? AND c.company_id = ?`, [req.params.id, req.companyId], (err, comanda) => {
    if (!comanda) return res.status(404).json({ error: 'Comanda não encontrada' });
    db.all(`SELECT ci.*, s.name as service_name FROM comanda_items ci JOIN services s ON ci.service_id = s.id WHERE ci.comanda_id = ?`, [req.params.id], (err, items) => {
      comanda.items = items;
      comanda.total_amount = comanda.total_amount || items.reduce((s,i) => s + i.total_price, 0);
      comanda.final_amount = comanda.final_amount || comanda.total_amount;
      res.json(comanda);
    });
  });
});
app.post('/api/comandas', authenticateToken, checkLicense, (req, res) => {
  const { client_id, professional_id, items, status, appointment_date } = req.body;
  db.run(`INSERT INTO comandas (company_id, client_id, professional_id, status, appointment_date) VALUES (?,?,?,?,?)`,
    [req.companyId, client_id, professional_id, status||'open', appointment_date], function(err) {
      if (err) return res.status(500).json({ error: err.message });
      const comandaId = this.lastID;
      let total = 0;
      const stmt = db.prepare(`INSERT INTO comanda_items (comanda_id, service_id, quantity, unit_price, total_price) VALUES (?,?,?,?,?)`);
      items?.forEach(i => { const tp = i.unit_price * i.quantity; total += tp; stmt.run(comandaId, i.service_id, i.quantity, i.unit_price, tp); });
      stmt.finalize();
      db.run(`UPDATE comandas SET total_amount = ?, final_amount = ? WHERE id = ?`, [total, total, comandaId]);
      res.json({ id: comandaId });
    });
});
app.put('/api/comandas/:id', authenticateToken, checkLicense, (req, res) => {
  const { client_id, professional_id, status, items, appointment_date } = req.body;
  db.run(`UPDATE comandas SET client_id=?, professional_id=?, status=?, appointment_date=?, updated_at=CURRENT_TIMESTAMP WHERE id=? AND company_id=?`,
    [client_id, professional_id, status, appointment_date, req.params.id, req.companyId], function(err) {
      if (this.changes === 0) return res.status(404).json({ error: 'Comanda não encontrada' });
      db.run(`DELETE FROM comanda_items WHERE comanda_id = ?`, [req.params.id], () => {
        if (items?.length) {
          let total = 0;
          const stmt = db.prepare(`INSERT INTO comanda_items (comanda_id, service_id, quantity, unit_price, total_price) VALUES (?,?,?,?,?)`);
          items.forEach(i => { const tp = i.unit_price * i.quantity; total += tp; stmt.run(req.params.id, i.service_id, i.quantity, i.unit_price, tp); });
          stmt.finalize();
          db.run(`UPDATE comandas SET total_amount = ?, final_amount = ? WHERE id = ?`, [total, total, req.params.id]);
        } else db.run(`UPDATE comandas SET total_amount = 0, final_amount = 0 WHERE id = ?`, [req.params.id]);
        res.json({ success: true });
      });
    });
});
app.put('/api/comandas/:id/status', authenticateToken, checkLicense, (req, res) => {
  db.run(`UPDATE comandas SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND company_id = ?`, [req.body.status, req.params.id, req.companyId], function(err) {
    if (this.changes === 0) return res.status(404).json({ error: 'Comanda não encontrada' });
    if (req.body.status === 'paid') {
      db.run(`UPDATE comandas SET payment_date = CURRENT_TIMESTAMP WHERE id = ?`, [req.params.id]);
      db.get(`SELECT client_id, professional_id, appointment_date FROM comandas WHERE id = ?`, [req.params.id], (e, c) => {
        if (c?.appointment_date) {
          const d = new Date(c.appointment_date);
          const s = new Date(d.getTime() - 36e5).toISOString();
          const e = new Date(d.getTime() + 36e5).toISOString();
          db.run(`UPDATE appointments SET status = 'completed' WHERE client_id=? AND professional_id=? AND appointment_date BETWEEN ? AND ? AND status='scheduled'`,
            [c.client_id, c.professional_id, s, e]);
        }
      });
    }
    res.json({ success: true });
  });
});
app.post('/api/comandas/:id/pay', authenticateToken, checkLicense, (req, res) => {
  const { amount, payment_method, coupon_id, discount_amount } = req.body;
  db.run(`INSERT INTO payments (comanda_id, amount, payment_method) VALUES (?,?,?)`, [req.params.id, amount, payment_method], err => {
    if (discount_amount > 0) db.run(`UPDATE comandas SET discount_amount = ?, final_amount = total_amount - ? WHERE id = ?`, [discount_amount, discount_amount, req.params.id]);
    if (coupon_id) db.run(`UPDATE coupons SET used_count = used_count + 1 WHERE id = ?`, [coupon_id]);
    res.json({ success: !err });
  });
});

// -------------------- CUPONS --------------------
app.post('/api/coupons/validate', authenticateToken, checkLicense, (req, res) => {
  db.get(`SELECT * FROM coupons WHERE company_id = ? AND code = ? AND active = 1 AND (valid_until IS NULL OR valid_until >= datetime('now')) AND used_count < usage_limit`,
    [req.companyId, req.body.code], (err, c) => c ? res.json({ valid: true, coupon: c }) : res.status(404).json({ error: 'Cupom inválido' }));
});
app.get('/api/coupons', authenticateToken, checkLicense, (req, res) => {
  db.all(`SELECT * FROM coupons WHERE company_id = ? ORDER BY created_at DESC`, [req.companyId], (err, rows) => res.json(rows));
});
app.post('/api/coupons', authenticateToken, checkLicense, (req, res) => {
  const { code, description, discount_type, discount_value, valid_until, usage_limit } = req.body;
  db.run(`INSERT INTO coupons (company_id, code, description, discount_type, discount_value, valid_until, usage_limit) VALUES (?,?,?,?,?,?,?)`,
    [req.companyId, code, description, discount_type||'percentage', discount_value, valid_until, usage_limit||1], function(err) { res.json({ id: this.lastID }); });
});
app.put('/api/coupons/:id', authenticateToken, checkLicense, (req, res) => {
  const { code, description, discount_type, discount_value, valid_until, usage_limit, active } = req.body;
  db.run(`UPDATE coupons SET code=?, description=?, discount_type=?, discount_value=?, valid_until=?, usage_limit=?, active=? WHERE id=? AND company_id=?`,
    [code, description, discount_type, discount_value, valid_until, usage_limit, active?1:0, req.params.id, req.companyId], err => res.json({ success: !err }));
});

// -------------------- AGENDAMENTOS --------------------
app.get('/api/appointments', authenticateToken, checkLicense, (req, res) => {
  const { start_date, end_date, professional_id, client_id, phone, status } = req.query;
  let query = `SELECT a.*, c.name as client_name, c.phone as client_phone, u.name as professional_name, s.name as service_name FROM appointments a JOIN clients c ON a.client_id=c.id JOIN users u ON a.professional_id=u.id JOIN services s ON a.service_id=s.id WHERE a.company_id = ?`;
  const params = [req.companyId];
  if (status) { query += ` AND a.status = ?`; params.push(status); } else { query += ` AND a.status = 'scheduled'`; }
  if (start_date && end_date) { query += ` AND DATE(a.appointment_date) BETWEEN ? AND ?`; params.push(start_date, end_date); }
  if (professional_id) { query += ` AND a.professional_id = ?`; params.push(professional_id); }
  if (client_id) { query += ` AND a.client_id = ?`; params.push(client_id); }
  if (phone) { query += ` AND c.phone LIKE ?`; params.push(`%${phone}%`); }
  query += ` ORDER BY a.appointment_date`;
  db.all(query, params, (err, rows) => res.json(rows));
});
app.post('/api/appointments', authenticateToken, checkLicense, (req, res) => {
  const { client_id, professional_id, service_id, appointment_date, duration } = req.body;
  db.run(`INSERT INTO appointments (company_id, client_id, professional_id, service_id, appointment_date, duration) VALUES (?,?,?,?,?,?)`,
    [req.companyId, client_id, professional_id, service_id, appointment_date, duration||30], function(err) { res.json({ id: this.lastID }); });
});
app.put('/api/appointments/:id', authenticateToken, checkLicense, (req, res) => {
  const { client_id, professional_id, service_id, appointment_date, status } = req.body;
  db.run(`UPDATE appointments SET client_id=?, professional_id=?, service_id=?, appointment_date=?, status=? WHERE id=? AND company_id=?`,
    [client_id, professional_id, service_id, appointment_date, status||'scheduled', req.params.id, req.companyId], err => res.json({ success: !err }));
});

// -------------------- RELATÓRIOS --------------------
app.get('/api/reports/financial', authenticateToken, checkLicense, (req, res) => {
  const { start_date, end_date } = req.query;
  db.all(`SELECT u.id, u.name, COALESCE(SUM(ci.total_price),0) as total, COALESCE(SUM(ci.total_price * u.commission_value/100.0),0) as commission FROM users u JOIN user_companies uc ON u.id = uc.user_id LEFT JOIN comandas c ON c.professional_id = u.id AND c.status='paid' AND c.company_id = ? LEFT JOIN comanda_items ci ON ci.comanda_id = c.id WHERE uc.company_id = ? AND c.payment_date BETWEEN ? AND ? GROUP BY u.id`,
    [req.companyId, req.companyId, start_date, end_date+' 23:59:59'], (err, rows) => {
      const rev = rows.reduce((s,r)=>s+r.total,0);
      res.json({ revenue: rev, avg_ticket: rev/(rows.length||1), by_professional: rows });
    });
});
app.get('/api/reports/ranking', authenticateToken, checkLicense, (req, res) => {
  const { start_date, end_date } = req.query;
  db.all(`SELECT u.name, COUNT(c.id) as total_services, COALESCE(SUM(ci.total_price),0) as total_revenue FROM users u JOIN user_companies uc ON u.id = uc.user_id LEFT JOIN comandas c ON c.professional_id = u.id AND c.status='paid' AND c.company_id = ? LEFT JOIN comanda_items ci ON ci.comanda_id = c.id WHERE uc.company_id = ? AND c.payment_date BETWEEN ? AND ? GROUP BY u.id ORDER BY total_revenue DESC`,
    [req.companyId, req.companyId, start_date, end_date+' 23:59:59'], (err, rows) => res.json(rows));
});
app.get('/api/reports/payment-methods', authenticateToken, checkLicense, (req, res) => {
  db.all(`SELECT p.payment_method, SUM(p.amount) as total FROM payments p JOIN comandas c ON p.comanda_id = c.id WHERE c.company_id = ? GROUP BY p.payment_method`, [req.companyId], (err, rows) => res.json(rows));
});
app.get('/api/reports/professional', authenticateToken, checkLicense, (req, res) => {
  const { start_date, end_date } = req.query;
  if (!start_date || !end_date) return res.status(400).json({ error: 'Datas de início e fim são obrigatórias' });
  const query = `
    SELECT 
      u.id, u.name,
      COALESCE(SUM(ci.total_price), 0) as gross_revenue,
      COALESCE(SUM(ci.total_price * u.commission_value/100.0), 0) as commission_earned,
      COUNT(DISTINCT c.id) as total_services,
      COUNT(DISTINCT c.client_id) as unique_clients,
      CASE WHEN COUNT(DISTINCT c.client_id) > 0 THEN ROUND(SUM(ci.total_price) / COUNT(DISTINCT c.client_id), 2) ELSE 0 END as avg_ticket_per_client,
      (SELECT cl.name FROM comandas c2 JOIN comanda_items ci2 ON c2.id = ci2.comanda_id JOIN clients cl ON c2.client_id = cl.id WHERE c2.professional_id = u.id AND c2.status = 'paid' AND c2.company_id = ? AND DATE(c2.payment_date) BETWEEN ? AND ? GROUP BY c2.client_id ORDER BY SUM(ci2.total_price) DESC LIMIT 1) as top_client_name,
      (SELECT SUM(ci3.total_price) FROM comandas c3 JOIN comanda_items ci3 ON c3.id = ci3.comanda_id WHERE c3.professional_id = u.id AND c3.status = 'paid' AND c3.company_id = ? AND DATE(c3.payment_date) BETWEEN ? AND ? GROUP BY c3.client_id ORDER BY SUM(ci3.total_price) DESC LIMIT 1) as top_client_spent
    FROM users u
    JOIN user_companies uc ON u.id = uc.user_id
    LEFT JOIN comandas c ON c.professional_id = u.id AND c.status = 'paid' AND c.company_id = ? AND DATE(c.payment_date) BETWEEN ? AND ?
    LEFT JOIN comanda_items ci ON ci.comanda_id = c.id
    WHERE uc.company_id = ?
    GROUP BY u.id ORDER BY gross_revenue DESC
  `;
  const params = [req.companyId, start_date, end_date, req.companyId, start_date, end_date, req.companyId, start_date, end_date, req.companyId];
  db.all(query, params, (err, rows) => { if (err) return res.status(500).json({ error: err.message }); res.json(rows); });
});

// -------------------- ANIVERSARIANTES --------------------
app.get('/api/birthdays', authenticateToken, checkLicense, (req, res) => {
  const month = (new Date().getMonth()+1).toString().padStart(2,'0');
  db.all(`SELECT * FROM clients WHERE company_id = ? AND strftime('%m', birth_date) = ?`, [req.companyId, month], (err, rows) => res.json(rows));
});
app.post('/api/send-birthday-message', authenticateToken, checkLicense, (req, res) => res.json({ success: true }));
app.post('/api/recover-password', (req, res) => res.json({ success: true }));

// ==================== MÓDULO FINANCEIRO (ADMIN ONLY) ====================
app.get('/api/financial/categories', authenticateToken, checkLicense, adminOnly, (req, res) => {
  db.all(`SELECT * FROM financial_categories WHERE company_id = ? ORDER BY name`, [req.companyId], (err, rows) => res.json(rows));
});
app.post('/api/financial/categories', authenticateToken, checkLicense, adminOnly, (req, res) => {
  const { name, type } = req.body;
  if (!name || !type) return res.status(400).json({ error: 'Nome e tipo são obrigatórios' });
  db.run(`INSERT INTO financial_categories (company_id, name, type) VALUES (?,?,?)`, [req.companyId, name, type], function(err) {
    if (err) return res.status(500).json({ error: err.message });
    res.json({ id: this.lastID });
  });
});
app.put('/api/financial/categories/:id', authenticateToken, checkLicense, adminOnly, (req, res) => {
  const { name, type } = req.body;
  db.run(`UPDATE financial_categories SET name=?, type=? WHERE id=? AND company_id=?`, [name, type, req.params.id, req.companyId], err => res.json({ success: !err }));
});
app.delete('/api/financial/categories/:id', authenticateToken, checkLicense, adminOnly, (req, res) => {
  db.run(`DELETE FROM financial_categories WHERE id=? AND company_id=?`, [req.params.id, req.companyId], err => res.json({ success: !err }));
});

app.get('/api/financial/accounts', authenticateToken, checkLicense, adminOnly, (req, res) => {
  const { type, status, start_date, end_date, category_id } = req.query;
  let query = `SELECT a.*, c.name as category_name FROM financial_accounts a LEFT JOIN financial_categories c ON a.category_id = c.id WHERE a.company_id = ?`;
  const params = [req.companyId];
  if (type) { query += ` AND a.type = ?`; params.push(type); }
  if (status) { query += ` AND a.status = ?`; params.push(status); }
  if (start_date && end_date) { query += ` AND a.due_date BETWEEN ? AND ?`; params.push(start_date, end_date); }
  if (category_id) { query += ` AND a.category_id = ?`; params.push(category_id); }
  query += ` ORDER BY a.due_date ASC`;
  db.all(query, params, (err, rows) => res.json(rows));
});
app.post('/api/financial/accounts', authenticateToken, checkLicense, adminOnly, (req, res) => {
  const { category_id, description, amount, due_date, type, notes } = req.body;
  if (!description || !amount || !due_date || !type) return res.status(400).json({ error: 'Campos obrigatórios' });
  db.run(`INSERT INTO financial_accounts (company_id, category_id, description, amount, due_date, type, notes) VALUES (?,?,?,?,?,?,?)`,
    [req.companyId, category_id, description, amount, due_date, type, notes], function(err) {
      if (err) return res.status(500).json({ error: err.message });
      res.json({ id: this.lastID });
    });
});
app.put('/api/financial/accounts/:id', authenticateToken, checkLicense, adminOnly, (req, res) => {
  const { category_id, description, amount, due_date, type, notes, status, payment_date, payment_method } = req.body;
  db.run(`UPDATE financial_accounts SET category_id=?, description=?, amount=?, due_date=?, type=?, notes=?, status=?, payment_date=?, payment_method=?, updated_at=CURRENT_TIMESTAMP WHERE id=? AND company_id=?`,
    [category_id, description, amount, due_date, type, notes, status, payment_date, payment_method, req.params.id, req.companyId], err => res.json({ success: !err }));
});
app.delete('/api/financial/accounts/:id', authenticateToken, checkLicense, adminOnly, (req, res) => {
  db.run(`DELETE FROM financial_accounts WHERE id=? AND company_id=?`, [req.params.id, req.companyId], err => res.json({ success: !err }));
});
app.put('/api/financial/accounts/:id/toggle-status', authenticateToken, checkLicense, adminOnly, (req, res) => {
  const { status, payment_date, payment_method } = req.body;
  db.run(`UPDATE financial_accounts SET status=?, payment_date=?, payment_method=?, updated_at=CURRENT_TIMESTAMP WHERE id=? AND company_id=?`,
    [status, payment_date || null, payment_method || null, req.params.id, req.companyId], err => res.json({ success: !err }));
});
app.get('/api/financial/summary', authenticateToken, checkLicense, adminOnly, (req, res) => {
  const { start_date, end_date } = req.query;
  const params = [req.companyId, start_date, end_date];
  db.get(`SELECT 
    COALESCE(SUM(CASE WHEN type='payable' AND status='paid' THEN amount ELSE 0 END),0) as total_expenses_paid,
    COALESCE(SUM(CASE WHEN type='payable' AND status='pending' THEN amount ELSE 0 END),0) as total_expenses_pending,
    COALESCE(SUM(CASE WHEN type='receivable' AND status='paid' THEN amount ELSE 0 END),0) as total_income_received,
    COALESCE(SUM(CASE WHEN type='receivable' AND status='pending' THEN amount ELSE 0 END),0) as total_income_pending
    FROM financial_accounts WHERE company_id = ? AND due_date BETWEEN ? AND ?`,
    params, (err, row) => {
      if (err) return res.status(500).json({ error: err.message });
      db.get(`SELECT COALESCE(SUM(final_amount),0) as total FROM comandas WHERE company_id=? AND status='paid' AND payment_date BETWEEN ? AND ?`, params, (e, r) => {
        res.json({ ...row, total_revenue: r?.total || 0 });
      });
    });
});
app.get('/api/financial/monthly-comparison', authenticateToken, checkLicense, adminOnly, (req, res) => {
  const { year } = req.query;
  const y = year || new Date().getFullYear();
  db.all(`SELECT 
    strftime('%m', due_date) as month,
    SUM(CASE WHEN type='payable' AND status='paid' THEN amount ELSE 0 END) as expenses,
    SUM(CASE WHEN type='receivable' AND status='paid' THEN amount ELSE 0 END) as income
    FROM financial_accounts WHERE company_id = ? AND strftime('%Y', due_date) = ? GROUP BY month ORDER BY month`,
    [req.companyId, y.toString()], (err, rows) => res.json(rows));
});

// ==================== PAINEL ADMIN ====================
app.get('/api/admin/companies', authenticateToken, superAdminOnly, (req, res) => {
  db.all(`SELECT * FROM companies ORDER BY created_at DESC`, (err, rows) => res.json(rows));
});
app.post('/api/admin/companies', authenticateToken, superAdminOnly, (req, res) => {
  const { razao_social, nome_fantasia, cnpj_cpf, telefone, email, cep, logradouro, numero, complemento, bairro, cidade, estado } = req.body;
  db.run(`INSERT INTO companies (razao_social, nome_fantasia, cnpj_cpf, telefone, email, cep, logradouro, numero, complemento, bairro, cidade, estado) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    [razao_social, nome_fantasia, cnpj_cpf, telefone, email, cep, logradouro, numero, complemento, bairro, cidade, estado], function(err) { res.json({ id: this.lastID }); });
});
app.put('/api/admin/companies/:id', authenticateToken, superAdminOnly, (req, res) => {
  const { razao_social, nome_fantasia, cnpj_cpf, telefone, email, cep, logradouro, numero, complemento, bairro, cidade, estado, status } = req.body;
  db.run(`UPDATE companies SET razao_social=?, nome_fantasia=?, cnpj_cpf=?, telefone=?, email=?, cep=?, logradouro=?, numero=?, complemento=?, bairro=?, cidade=?, estado=?, status=? WHERE id=?`,
    [razao_social, nome_fantasia, cnpj_cpf, telefone, email, cep, logradouro, numero, complemento, bairro, cidade, estado, status, req.params.id], err => res.json({ success: !err }));
});
app.delete('/api/admin/companies/:id', authenticateToken, superAdminOnly, (req, res) => {
  db.run(`DELETE FROM companies WHERE id = ?`, [req.params.id], err => res.json({ success: !err }));
});
app.get('/api/admin/licenses/:companyId', authenticateToken, superAdminOnly, (req, res) => {
  db.all(`SELECT * FROM company_licenses WHERE company_id = ? ORDER BY start_date DESC`, [req.params.companyId], (err, rows) => res.json(rows));
});
app.post('/api/admin/licenses', authenticateToken, superAdminOnly, (req, res) => {
  const { company_id, plan_name, license_days, start_date, amount_paid, payment_method } = req.body;
  const end = new Date(start_date); end.setDate(end.getDate() + license_days);
  db.run(`INSERT INTO company_licenses (company_id, plan_name, license_days, start_date, end_date, amount_paid, payment_method) VALUES (?,?,?,?,?,?,?)`,
    [company_id, plan_name, license_days, start_date, end.toISOString().slice(0,10), amount_paid, payment_method], function(err) { res.json({ id: this.lastID }); });
});
app.get('/api/admin/users', authenticateToken, superAdminOnly, (req, res) => {
  db.all(`SELECT u.*, GROUP_CONCAT(c.nome_fantasia) as companies FROM users u LEFT JOIN user_companies uc ON u.id=uc.user_id LEFT JOIN companies c ON uc.company_id=c.id GROUP BY u.id`, (err, rows) => res.json(rows));
});
app.post('/api/admin/users', authenticateToken, superAdminOnly, async (req, res) => {
  const { name, email, password, type, companies } = req.body;
  if (!name || !email || !password) return res.status(400).json({ error: 'Campos obrigatórios' });
  const hashed = await bcrypt.hash(password, 10);
  db.run(`INSERT INTO users (name, email, password, type) VALUES (?,?,?,?)`, [name, email, hashed, type||'professional'], function(err) {
    if (err) return res.status(500).json({ error: err.message });
    const userId = this.lastID;
    if (companies?.length) {
      const stmt = db.prepare(`INSERT INTO user_companies (user_id, company_id) VALUES (?,?)`);
      companies.forEach(cid => stmt.run(userId, cid));
      stmt.finalize();
    }
    res.json({ id: userId });
  });
});
app.put('/api/admin/users/:id', authenticateToken, superAdminOnly, (req, res) => {
  const { name, email, type, active, companies, password } = req.body;
  let query = `UPDATE users SET name=?, email=?, type=?, active=?`;
  let params = [name, email, type, active];
  if (password) { query += `, password=?`; const hashed = bcrypt.hashSync(password, 10); params.push(hashed); }
  query += ` WHERE id=?`; params.push(req.params.id);
  db.run(query, params, err => {
    if (err) return res.status(500).json({ error: err.message });
    db.run(`DELETE FROM user_companies WHERE user_id = ?`, [req.params.id], () => {
      if (companies?.length) {
        const stmt = db.prepare(`INSERT INTO user_companies (user_id, company_id) VALUES (?,?)`);
        companies.forEach(cid => stmt.run(req.params.id, cid));
        stmt.finalize();
      }
      res.json({ success: true });
    });
  });
});
app.delete('/api/admin/users/:id', authenticateToken, superAdminOnly, (req, res) => {
  db.run(`DELETE FROM users WHERE id = ?`, [req.params.id], err => res.json({ success: !err }));
});
app.get('/api/admin/stats', authenticateToken, superAdminOnly, (req, res) => {
  db.get(`SELECT COUNT(*) as total FROM companies`, (e, t) => {
    db.get(`SELECT COUNT(*) as active FROM companies WHERE status='active'`, (e, a) => {
      db.get(`SELECT COUNT(*) as expired FROM companies WHERE status='expired' OR id IN (SELECT company_id FROM company_licenses WHERE end_date < date('now'))`, (e, ex) => {
        db.get(`SELECT COUNT(*) as blocked FROM companies WHERE status='blocked'`, (e, b) => {
          db.get(`SELECT SUM(amount_paid) as revenue FROM company_licenses`, (e, r) => {
            res.json({ total: t.total, active: a.active, expired: ex.expired, blocked: b.blocked, revenue: r.revenue||0 });
          });
        });
      });
    });
  });
});
app.get('/api/admin/backup/:companyId', authenticateToken, superAdminOnly, (req, res) => {
  const backupFile = path.join(backupDir, `backup_${req.params.companyId}_${Date.now()}.db`);
  fs.copyFile(path.join(__dirname, 'barbearia.db'), backupFile, err => err ? res.status(500).json({ error: err.message }) : res.download(backupFile));
});
app.post('/api/admin/restore', authenticateToken, superAdminOnly, backupUpload.single('backup'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Nenhum arquivo' });
  fs.copyFile(req.file.path, path.join(__dirname, 'barbearia.db'), err => {
    fs.unlink(req.file.path, () => {});
    err ? res.status(500).json({ error: err.message }) : res.json({ success: true });
  });
});

// ==================== FRONTEND EMBUTIDO (CORRIGIDO) ====================
app.get('/', (req, res) => {
  res.send(`<!DOCTYPE html><html lang="pt-br"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover"><title>Barbearia SEICTECH - Gestão Profissional</title><script src="https://cdn.tailwindcss.com"></script><link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.0.0-beta3/css/all.min.css"><script src="https://cdn.jsdelivr.net/npm/chart.js"></script><script src="https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js"></script><script src="https://cdn.sheetjs.com/xlsx-0.20.2/package/dist/xlsx.full.min.js"></script><style>
*{transition:all 0.2s ease}body{overflow-x:hidden}.sidebar{transition:transform 0.3s ease,width 0.3s ease;width:280px;position:fixed;top:0;left:0;bottom:0;z-index:40;background:#1f2937}.sidebar.collapsed{width:80px}.sidebar.collapsed .menu-text{display:none}.sidebar.collapsed .sidebar-header-text{display:none}.sidebar.collapsed .menu-item{justify-content:center}.sidebar.collapsed .user-info{display:none}.main-content{margin-left:280px;transition:margin-left 0.3s ease;min-height:100vh}.main-content.collapsed{margin-left:80px}.sidebar-overlay{position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.5);z-index:35;display:none}@media (max-width:768px){.sidebar{transform:translateX(-100%);width:280px;box-shadow:2px 0 10px rgba(0,0,0,0.1)}.sidebar.open{transform:translateX(0)}.sidebar.collapsed{width:280px;transform:translateX(-100%)}.sidebar.collapsed.open{transform:translateX(0)}.main-content{margin-left:0!important}.sidebar-toggle-btn{display:none!important}}.card-hover:hover{transform:translateY(-4px);box-shadow:0 12px 24px rgba(0,0,0,0.1)}.status-badge{padding:4px 12px;border-radius:20px;font-size:12px;font-weight:bold}.status-open{background:#fef3c7;color:#92400e}.status-in_progress{background:#dbeafe;color:#1e40af}.status-paid{background:#d1fae5;color:#065f46}.modal{display:none;position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.5);justify-content:center;align-items:center;z-index:1000}.modal-content{background:white;border-radius:20px;width:90%;max-width:700px;max-height:90vh;overflow-y:auto;padding:24px}.payment-method-btn{padding:10px 16px;border-radius:40px;text-align:center;cursor:pointer;background:#f3f4f6;border:1px solid #e5e7eb;font-weight:500}.payment-method-btn.selected{background:#f59e0b;color:white;border-color:#f59e0b;box-shadow:0 2px 8px rgba(245,158,11,0.3)}.card-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:1rem}.star-gold{color:gold;text-shadow:0 0 2px black}.tab-active{border-bottom:3px solid #f59e0b;color:#f59e0b;font-weight:bold}.loader{border:3px solid #f3f4f6;border-top:3px solid #f59e0b;border-radius:50%;width:40px;height:40px;animation:spin 1s linear infinite;margin:20px auto}@keyframes spin{0%{transform:rotate(0deg)}100%{transform:rotate(360deg)}}.toast{position:fixed;bottom:24px;right:24px;background:#1f2937;color:white;padding:12px 20px;border-radius:40px;box-shadow:0 8px 20px rgba(0,0,0,0.2);z-index:2000;display:flex;align-items:center;gap:8px;animation:slideIn 0.3s ease}.toast.success{background:#059669}.toast.error{background:#dc2626}.toast i{font-size:1.2rem}@keyframes slideIn{from{opacity:0;transform:translateX(100%)}to{opacity:1;transform:translateX(0)}}.service-item-row{display:flex;gap:8px;margin-bottom:8px;align-items:center}.service-item-row select,.service-item-row input{padding:8px;border:1px solid #e2e8f0;border-radius:8px}.admin-tab{padding:10px 20px;cursor:pointer;border-bottom:2px solid transparent}.admin-tab.tab-active{border-bottom-color:#f59e0b;color:#f59e0b;font-weight:bold}.sidebar-toggle-btn{background:transparent;border:none;color:#9ca3af;cursor:pointer;font-size:1.5rem;padding:0 10px}.sidebar-toggle-btn:hover{color:white}
</style></head><body class="bg-gradient-to-br from-gray-50 to-gray-100"><div id="sidebarOverlay" class="sidebar-overlay"></div><div id="loginScreen" class="min-h-screen flex items-center justify-center bg-gradient-to-br from-gray-800 to-gray-900"><div class="bg-white/95 backdrop-blur-sm p-8 rounded-2xl shadow-2xl w-full max-w-md border border-white/20"><div class="text-center mb-6"><i class="fas fa-cut text-5xl text-amber-500"></i><h1 class="text-3xl font-bold mt-2 text-gray-800">Barbearia SEICTECH</h1><p class="text-gray-500">Sistema de Gestão Profissional</p></div><form id="loginForm"><div class="mb-4"><label class="block text-gray-700 font-medium">Email</label><input type="email" id="loginEmail" class="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-amber-400 focus:outline-none" required></div><div class="mb-4"><label class="block text-gray-700 font-medium">Senha</label><input type="password" id="loginPassword" class="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-amber-400 focus:outline-none" required></div><div class="flex items-center justify-between mb-4"><label class="flex items-center text-sm"><input type="checkbox" id="savePassword" class="mr-2"> Salvar senha</label><a href="#" id="forgotPasswordLink" class="text-amber-600 text-sm hover:underline">Esqueceu a senha?</a></div><button type="submit" class="w-full bg-amber-600 text-white py-2 rounded-lg hover:bg-amber-700 transition shadow-md">Entrar</button></form><div class="mt-6 text-center text-xs text-gray-400">Desenvolvido por SEICTECH</div></div></div><div id="appScreen" class="hidden"><div class="flex min-h-screen"><div id="sidebar" class="sidebar flex-shrink-0 overflow-y-auto shadow-xl text-white"><div class="p-5 border-b border-gray-700 flex items-center justify-between"><div class="flex items-center space-x-3"><i class="fas fa-cut text-2xl text-amber-400"></i><span class="text-xl font-bold sidebar-header-text">Barbearia SEICTECH</span></div><button id="sidebarToggle" class="sidebar-toggle-btn hidden md:block"><i class="fas fa-chevron-left" id="toggleIcon"></i></button></div><div class="mt-2 text-sm text-gray-400 px-5 user-info" id="userNameDisplay"></div><nav class="p-4 space-y-1"><a href="#" data-page="dashboard" class="menu-item flex items-center space-x-3 p-3 rounded-lg hover:bg-gray-800 transition"><i class="fas fa-chart-line w-5"></i><span class="menu-text">Dashboard</span></a><a href="#" data-page="comandas" class="menu-item flex items-center space-x-3 p-3 rounded-lg hover:bg-gray-800 transition"><i class="fas fa-receipt w-5"></i><span class="menu-text">Comandas</span></a><a href="#" data-page="clientes" class="menu-item flex items-center space-x-3 p-3 rounded-lg hover:bg-gray-800 transition"><i class="fas fa-users w-5"></i><span class="menu-text">Clientes</span></a><a href="#" data-page="servicos" class="menu-item flex items-center space-x-3 p-3 rounded-lg hover:bg-gray-800 transition"><i class="fas fa-cut w-5"></i><span class="menu-text">Serviços</span></a><a href="#" data-page="produtos" class="menu-item flex items-center space-x-3 p-3 rounded-lg hover:bg-gray-800 transition"><i class="fas fa-boxes w-5"></i><span class="menu-text">Produtos/Estoque</span></a><a href="#" data-page="agenda" class="menu-item flex items-center space-x-3 p-3 rounded-lg hover:bg-gray-800 transition"><i class="fas fa-calendar-alt w-5"></i><span class="menu-text">Agenda</span></a><a href="#" data-page="usuarios" class="menu-item flex items-center space-x-3 p-3 rounded-lg hover:bg-gray-800 transition"><i class="fas fa-user-cog w-5"></i><span class="menu-text">Usuários</span></a><a href="#" data-page="relatorios" class="menu-item flex items-center space-x-3 p-3 rounded-lg hover:bg-gray-800 transition"><i class="fas fa-chart-bar w-5"></i><span class="menu-text">Relatórios</span></a><a href="#" data-page="cupons" class="menu-item flex items-center space-x-3 p-3 rounded-lg hover:bg-gray-800 transition"><i class="fas fa-ticket-alt w-5"></i><span class="menu-text">Cupons</span></a><a href="#" data-page="aniversariantes" class="menu-item flex items-center space-x-3 p-3 rounded-lg hover:bg-gray-800 transition"><i class="fas fa-birthday-cake w-5"></i><span class="menu-text">Aniversariantes</span></a><a href="#" data-page="ranking" class="menu-item flex items-center space-x-3 p-3 rounded-lg hover:bg-gray-800 transition"><i class="fas fa-trophy w-5"></i><span class="menu-text">Ranking</span></a><a href="#" data-page="configuracoes" class="menu-item flex items-center space-x-3 p-3 rounded-lg hover:bg-gray-800 transition"><i class="fas fa-cog w-5"></i><span class="menu-text">Configurações</span></a><a href="#" data-page="financeiro" id="financeiroMenuLink" class="menu-item flex items-center space-x-3 p-3 rounded-lg hover:bg-gray-800 transition hidden"><i class="fas fa-dollar-sign w-5"></i><span class="menu-text">Financeiro</span></a><a href="#" data-page="admin" id="adminMenuLink" class="menu-item flex items-center space-x-3 p-3 rounded-lg hover:bg-gray-800 transition hidden"><i class="fas fa-shield-alt w-5"></i><span class="menu-text">Painel ADM</span></a><hr class="border-gray-700 my-3"><a href="#" id="logoutBtn" class="flex items-center space-x-3 p-3 rounded-lg hover:bg-red-800 text-red-400 transition"><i class="fas fa-sign-out-alt w-5"></i><span class="menu-text">Sair</span></a></nav></div><div id="mainContent" class="main-content flex-1"><div class="bg-white/80 backdrop-blur-sm shadow-md p-4 flex items-center justify-between sticky top-0 z-10 border-b border-gray-200"><div class="flex items-center gap-2"><button id="mobileMenuBtn" class="md:hidden text-gray-600 text-2xl"><i class="fas fa-bars"></i></button><button id="desktopToggleBtn" class="hidden md:block text-gray-600 text-2xl"><i class="fas fa-bars"></i></button><h2 id="pageTitle" class="text-xl font-semibold text-gray-800">Dashboard</h2></div><div></div></div><div id="pageContent" class="p-4 md:p-6"></div></div></div></div><div id="genericModal" class="modal"><div class="modal-content"><div class="flex justify-between items-center mb-4"><h3 id="modalTitle" class="text-xl font-bold">Título</h3><button onclick="window.closeModal()" class="text-gray-500 hover:text-gray-700"><i class="fas fa-times text-xl"></i></button></div><form id="modalForm"><div id="modalFields"></div><div class="flex justify-end gap-2 mt-6" id="modalFooter"><button type="button" onclick="window.closeModal()" class="px-4 py-2 bg-gray-200 rounded-lg hover:bg-gray-300">Cancelar</button><button type="submit" class="px-4 py-2 bg-amber-600 text-white rounded-lg hover:bg-amber-700">Salvar</button></div></form></div></div><script>
(function(){
    const API_URL = ''; let token = localStorage.getItem('token'); let currentUser = null; let currentModalCallback = null; let pieChart = null, barChart = null; let config = { professional_of_month_enabled: true }; let companyConfig = {}; let currentFilterStatus = 'open'; let comandasCache = []; let professionalsList = []; let clientsList = []; let birthdayMessage = localStorage.getItem('birthdayMessage') || 'Feliz aniversário! 🎂🎉 Aproveite seu dia especial!';
    let sidebarCollapsed = localStorage.getItem('sidebarCollapsed') === 'true'; const isMobile = () => window.innerWidth <= 768;
    const loginScreen = document.getElementById('loginScreen'), appScreen = document.getElementById('appScreen'), pageContent = document.getElementById('pageContent'), pageTitle = document.getElementById('pageTitle'), userNameDisplay = document.getElementById('userNameDisplay'), sidebar = document.getElementById('sidebar'), mainContentDiv = document.getElementById('mainContent'), toggleIcon = document.getElementById('toggleIcon'), overlay = document.getElementById('sidebarOverlay');
    function applySidebarState() {
        if (isMobile()) { mainContentDiv.classList.remove('collapsed'); sidebar.classList.remove('collapsed'); if (toggleIcon) { toggleIcon.classList.remove('fa-chevron-right'); toggleIcon.classList.add('fa-chevron-left'); } overlay.style.display = 'none'; }
        else { if (sidebarCollapsed) { sidebar.classList.add('collapsed'); mainContentDiv.classList.add('collapsed'); if (toggleIcon) { toggleIcon.classList.remove('fa-chevron-left'); toggleIcon.classList.add('fa-chevron-right'); } } else { sidebar.classList.remove('collapsed'); mainContentDiv.classList.remove('collapsed'); if (toggleIcon) { toggleIcon.classList.remove('fa-chevron-right'); toggleIcon.classList.add('fa-chevron-left'); } } }
    }
    function toggleSidebar() { if (isMobile()) { sidebar.classList.toggle('open'); overlay.style.display = sidebar.classList.contains('open') ? 'block' : 'none'; } else { sidebarCollapsed = !sidebarCollapsed; localStorage.setItem('sidebarCollapsed', sidebarCollapsed); applySidebarState(); } }
    function closeMobileMenu() { if (isMobile()) { sidebar.classList.remove('open'); overlay.style.display = 'none'; } }
    window.showToast = function(message, type = 'success') { const toast = document.createElement('div'); toast.className = \`toast \${type}\`; toast.innerHTML = \`<i class="fas \${type==='success'?'fa-check-circle':'fa-exclamation-circle'}"></i><span>\${message}</span>\`; document.body.appendChild(toast); setTimeout(() => toast.remove(), 4000); };
    if (token) verifyTokenAndLoadApp(); else loadSavedCredentials();
    function loadSavedCredentials() { const savedEmail = localStorage.getItem('savedEmail'), savedPass = localStorage.getItem('savedPassword'); if (savedEmail && savedPass) { document.getElementById('loginEmail').value = savedEmail; document.getElementById('loginPassword').value = savedPass; document.getElementById('savePassword').checked = true; } }
    async function verifyTokenAndLoadApp() {
        try { const res = await fetch(\`\${API_URL}/api/config\`, { headers: { 'Authorization': \`Bearer \${token}\` } });
            if (res.ok) { const userData = JSON.parse(atob(token.split('.')[1])); currentUser = userData; userNameDisplay.innerText = \`Olá, \${userData.name || 'Usuário'}\`; loginScreen.classList.add('hidden'); appScreen.classList.remove('hidden'); if (currentUser.type === 'super_admin') document.getElementById('adminMenuLink').classList.remove('hidden'); if (currentUser.type === 'admin' || currentUser.type === 'super_admin') { document.getElementById('financeiroMenuLink').classList.remove('hidden'); } applySidebarState(); await loadConfig(); await loadCompanyConfig(); loadPage('dashboard'); setupEventListeners(); } else throw new Error(); }
        catch(e) { localStorage.removeItem('token'); loginScreen.classList.remove('hidden'); appScreen.classList.add('hidden'); }
    }
    async function loadConfig() { try { const res = await fetch(\`\${API_URL}/api/config\`, { headers: { 'Authorization': \`Bearer \${token}\` } }); config = await res.json(); } catch(e) {} }
    async function loadCompanyConfig() { try { const res = await fetch(\`\${API_URL}/api/company-config\`, { headers: { 'Authorization': \`Bearer \${token}\` } }); companyConfig = await res.json(); } catch(e) {} }
    document.getElementById('loginForm').addEventListener('submit', async (e) => {
        e.preventDefault(); const email = document.getElementById('loginEmail').value, password = document.getElementById('loginPassword').value, save = document.getElementById('savePassword').checked;
        try { const res = await fetch(\`\${API_URL}/api/login\`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) }); const data = await res.json();
            if (res.ok) { token = data.token; localStorage.setItem('token', token); if (save) { localStorage.setItem('savedEmail', email); localStorage.setItem('savedPassword', password); } else { localStorage.removeItem('savedEmail'); localStorage.removeItem('savedPassword'); } currentUser = data.user; userNameDisplay.innerText = \`Olá, \${data.user.name}\`; loginScreen.classList.add('hidden'); appScreen.classList.remove('hidden'); if (currentUser.type === 'super_admin') document.getElementById('adminMenuLink').classList.remove('hidden'); if (currentUser.type === 'admin' || currentUser.type === 'super_admin') { document.getElementById('financeiroMenuLink').classList.remove('hidden'); } applySidebarState(); await loadConfig(); await loadCompanyConfig(); loadPage('dashboard'); setupEventListeners(); } else alert('Credenciais inválidas'); }
        catch(error) { alert('Erro ao conectar ao servidor.'); }
    });
    document.getElementById('forgotPasswordLink').addEventListener('click', async (e) => { e.preventDefault(); const email = prompt('Digite seu email para recuperar a senha:'); if(email) { alert('Email de recuperação enviado!'); } });
    function setupEventListeners() {
        document.querySelectorAll('.menu-item').forEach(item => { item.addEventListener('click', (e) => { e.preventDefault(); const page = item.dataset.page; if(page) { loadPage(page); closeMobileMenu(); } }); });
        document.getElementById('logoutBtn').addEventListener('click', () => { localStorage.removeItem('token'); location.reload(); });
        document.getElementById('mobileMenuBtn').addEventListener('click', toggleSidebar); document.getElementById('desktopToggleBtn').addEventListener('click', toggleSidebar); document.getElementById('sidebarToggle').addEventListener('click', toggleSidebar);
        overlay.addEventListener('click', closeMobileMenu); window.addEventListener('resize', () => { if (!isMobile()) { overlay.style.display = 'none'; sidebar.classList.remove('open'); } applySidebarState(); });
    }
    async function loadPage(page) {
        pageTitle.innerText = page.charAt(0).toUpperCase() + page.slice(1);
        try {
            switch(page) {
                case 'dashboard': await renderDashboard(); break;
                case 'comandas': await renderComandas(); break;
                case 'clientes': await renderClientes(); break;
                case 'servicos': await renderServicos(); break;
                case 'produtos': await renderProdutos(); break;
                case 'agenda': await renderAgenda(); break;
                case 'usuarios': await renderUsuarios(); break;
                case 'relatorios': await renderRelatorios(); break;
                case 'cupons': await renderCupons(); break;
                case 'aniversariantes': await renderAniversariantes(); break;
                case 'ranking': await renderRanking(); break;
                case 'configuracoes': await renderConfiguracoes(); break;
                case 'financeiro': await renderFinanceiro(); break;
                case 'admin': await renderAdminPanel(); break;
                default: renderDashboard();
            }
        } catch (err) { console.error(err); pageContent.innerHTML = '<p class="text-red-500 p-4">Erro ao carregar página.</p>'; }
    }
    window.openModal = function(title, fieldsHtml, onSubmitCallback) { document.getElementById('modalTitle').innerText = title; document.getElementById('modalFields').innerHTML = fieldsHtml; document.getElementById('genericModal').style.display = 'flex'; currentModalCallback = onSubmitCallback; document.getElementById('modalFooter').style.display = 'flex'; };
    window.closeModal = function() { document.getElementById('genericModal').style.display = 'none'; currentModalCallback = null; };
    document.getElementById('modalForm').addEventListener('submit', async (e) => { e.preventDefault(); if(currentModalCallback) await currentModalCallback(); window.closeModal(); });

    // ========== FUNÇÕES DE RENDERIZAÇÃO (COMPLETAS) ==========
    async function renderDashboard() {
        const today = new Date().toISOString().slice(0,10), firstDay = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().slice(0,10);
        pageContent.innerHTML = \`<div class="bg-white rounded-2xl shadow-md p-5 mb-6 border border-gray-100"><label class="block font-semibold text-gray-700 mb-2">📅 Período de análise:</label><div class="flex flex-wrap gap-3 items-end"><div><label class="text-sm text-gray-500">Data inicial</label><input type="date" id="startDateDash" value="\${firstDay}" class="border p-2 rounded-lg"></div><div><label class="text-sm text-gray-500">Data final</label><input type="date" id="endDateDash" value="\${today}" class="border p-2 rounded-lg"></div><button id="applyDateFilter" class="bg-amber-600 text-white px-5 py-2 rounded-lg shadow hover:bg-amber-700 transition"><i class="fas fa-sync-alt mr-1"></i> Atualizar</button></div></div><div class="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8"><div class="bg-gradient-to-br from-white to-orange-50 p-6 rounded-2xl shadow-md border-l-8 border-amber-500 card-hover"><i class="fas fa-dollar-sign text-3xl text-amber-600"></i><h3 class="text-gray-500 mt-2">Faturamento no período</h3><p id="revenuePeriod" class="text-3xl font-bold text-gray-800">R$ 0,00</p></div><div class="bg-gradient-to-br from-white to-blue-50 p-6 rounded-2xl shadow-md border-l-8 border-blue-500 card-hover"><i class="fas fa-ticket-alt text-3xl text-blue-600"></i><h3 class="text-gray-500 mt-2">Ticket médio</h3><p id="avgTicketPeriod" class="text-3xl font-bold text-gray-800">R$ 0,00</p></div><div class="bg-gradient-to-br from-white to-purple-50 p-6 rounded-2xl shadow-md border-l-8 border-purple-500 card-hover"><i class="fas fa-crown text-3xl text-yellow-500"></i><h3 class="text-gray-500 mt-2">Profissional destaque</h3><p id="topProfessional" class="text-xl font-bold text-gray-800">-</p></div></div><div class="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-8"><div class="bg-white p-5 rounded-2xl shadow-md"><canvas id="pieChart" height="200"></canvas></div><div class="bg-white p-5 rounded-2xl shadow-md"><canvas id="barChart" height="200"></canvas></div></div><div class="bg-white rounded-2xl shadow-md overflow-hidden"><div class="px-6 py-4 bg-gray-50 border-b border-gray-200"><h3 class="font-bold text-gray-700"><i class="fas fa-users mr-2"></i> Detalhamento por Profissional</h3></div><div id="profTable" class="p-4"></div></div>\`;
        document.getElementById('applyDateFilter').addEventListener('click', () => updateDashboard()); await updateDashboard();
    }
    async function updateDashboard() {
        const start = document.getElementById('startDateDash').value, end = document.getElementById('endDateDash').value; if (!start || !end) return;
        try { const res = await fetch(\`\${API_URL}/api/reports/financial?start_date=\${start}&end_date=\${end}\`, { headers: { 'Authorization': \`Bearer \${token}\` } }); const data = await res.json();
            document.getElementById('revenuePeriod').innerHTML = \`R$ \${(data.revenue || 0).toFixed(2)}\`; document.getElementById('avgTicketPeriod').innerHTML = \`R$ \${(data.avg_ticket || 0).toFixed(2)}\`;
            const topProf = data.by_professional?.reduce((max, p) => p.total > max.total ? p : max, { total: 0 }); document.getElementById('topProfessional').innerHTML = topProf?.name ? \`\${topProf.name} <i class="fas fa-star text-yellow-400 ml-1"></i>\` : '-';
            let tableHtml = \`<div class="overflow-x-auto"><table class="w-full"><thead class="bg-gray-100"><tr><th class="p-3 text-left">Profissional</th><th class="p-3 text-right">Faturamento (R$)</th><th class="p-3 text-right">Comissão (R$)</th></tr></thead><tbody>\`;
            (data.by_professional || []).forEach(p => tableHtml += \`<tr class="border-b"><td class="p-3 font-medium">\${p.name}</td><td class="p-3 text-right text-green-600">R$ \${(p.total || 0).toFixed(2)}</td><td class="p-3 text-right text-blue-600">R$ \${(p.commission || 0).toFixed(2)}</td></tr>\`);
            tableHtml += \`</tbody></table></div>\`; document.getElementById('profTable').innerHTML = tableHtml;
            const labels = (data.by_professional || []).map(p => p.name); const values = (data.by_professional || []).map(p => p.total);
            if (pieChart) pieChart.destroy(); if (barChart) barChart.destroy();
            pieChart = new Chart(document.getElementById('pieChart'), { type: 'pie', data: { labels, datasets: [{ data: values, backgroundColor: ['#f59e0b','#3b82f6','#10b981','#ef4444','#8b5cf6'] }] } });
            barChart = new Chart(document.getElementById('barChart'), { type: 'bar', data: { labels, datasets: [{ label: 'Faturamento (R$)', data: values, backgroundColor: '#f59e0b' }] } });
        } catch(e) { document.getElementById('profTable').innerHTML = '<p class="text-red-500 text-center py-4">Erro ao carregar dados.</p>'; }
    }

    async function renderComandas() {
        const [profRes, clientRes] = await Promise.all([ fetch(\`\${API_URL}/api/users\`, { headers: { 'Authorization': \`Bearer \${token}\` } }), fetch(\`\${API_URL}/api/clients\`, { headers: { 'Authorization': \`Bearer \${token}\` } }) ]);
        professionalsList = await profRes.json(); clientsList = await clientRes.json(); const today = new Date().toISOString().slice(0,10);
        pageContent.innerHTML = \`<div class="mb-4"><button onclick="window.showAddComandaModal()" class="bg-amber-600 text-white px-5 py-2 rounded-lg shadow hover:bg-amber-700 transition"><i class="fas fa-plus mr-1"></i> Nova Comanda</button></div><div class="border-b border-gray-200 mb-6"><div class="flex gap-6"><button class="tab-btn py-2 px-1 text-gray-600 hover:text-amber-600 transition" data-status="open"><i class="fas fa-clock mr-1"></i> Aguardando <span id="countOpen" class="bg-gray-200 text-gray-700 rounded-full px-2 py-0.5 text-xs ml-1">0</span></button><button class="tab-btn py-2 px-1 text-gray-600 hover:text-amber-600 transition" data-status="in_progress"><i class="fas fa-spinner mr-1"></i> Em Atendimento <span id="countInProgress" class="bg-gray-200 text-gray-700 rounded-full px-2 py-0.5 text-xs ml-1">0</span></button><button class="tab-btn py-2 px-1 text-gray-600 hover:text-amber-600 transition" data-status="paid"><i class="fas fa-check-circle mr-1"></i> Concluídos <span id="countPaid" class="bg-gray-200 text-gray-700 rounded-full px-2 py-0.5 text-xs ml-1">0</span></button></div></div><div id="filterPanel" class="bg-white rounded-xl shadow p-4 mb-4 hidden"><div class="grid grid-cols-1 md:grid-cols-4 gap-3 items-end"><div><label class="text-sm text-gray-600">Data Início</label><input type="date" id="filterStartDate" value="\${today}" class="w-full border p-2 rounded-lg"></div><div><label class="text-sm text-gray-600">Data Fim</label><input type="date" id="filterEndDate" value="\${today}" class="w-full border p-2 rounded-lg"></div><div><label class="text-sm text-gray-600">Profissional</label><select id="filterProfessional" class="w-full border p-2 rounded-lg"><option value="">Todos</option>\${professionalsList.filter(p=>p.type==='professional').map(p=>\`<option value="\${p.id}">\${p.name}</option>\`).join('')}</select></div><div><label class="text-sm text-gray-600">Cliente</label><select id="filterClient" class="w-full border p-2 rounded-lg"><option value="">Todos</option>\${clientsList.map(c=>\`<option value="\${c.id}">\${c.name}</option>\`).join('')}</select></div></div><div class="flex justify-between items-center mt-3"><button id="applyFilterBtn" class="bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700"><i class="fas fa-filter mr-1"></i> Filtrar</button><button id="clearFilterBtn" class="text-gray-600 hover:text-gray-800"><i class="fas fa-times-circle mr-1"></i> Limpar</button><div class="text-lg font-semibold">Total no período: <span id="periodTotal" class="text-green-600">R$ 0,00</span></div></div></div><div id="comandasContainer" class="card-grid"></div>\`;
        const res = await fetch(\`\${API_URL}/api/comandas\`, { headers: { 'Authorization': \`Bearer \${token}\` } }); comandasCache = await res.json(); updateCounters();
        document.querySelectorAll('.tab-btn').forEach(btn => { btn.addEventListener('click', async () => { const status = btn.dataset.status; currentFilterStatus = status; document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('tab-active', 'border-b-2', 'border-amber-500', 'text-amber-600')); btn.classList.add('tab-active', 'border-b-2', 'border-amber-500', 'text-amber-600'); const filterPanel = document.getElementById('filterPanel'); if (status === 'paid') { filterPanel.classList.remove('hidden'); await loadFilteredComandas(); } else { filterPanel.classList.add('hidden'); await loadComandasByStatus(status); } }); });
        document.getElementById('applyFilterBtn').addEventListener('click', loadFilteredComandas);
        document.getElementById('clearFilterBtn').addEventListener('click', () => { document.getElementById('filterStartDate').value = today; document.getElementById('filterEndDate').value = today; document.getElementById('filterProfessional').value = ''; document.getElementById('filterClient').value = ''; loadFilteredComandas(); });
        document.querySelector('.tab-btn').classList.add('tab-active', 'border-b-2', 'border-amber-500', 'text-amber-600'); await loadComandasByStatus('open');
    }
    async function loadComandasByStatus(status) { const res = await fetch(\`\${API_URL}/api/comandas?status=\${status}\`, { headers: { 'Authorization': \`Bearer \${token}\` } }); const data = await res.json(); if (status === 'open' || status === 'in_progress') comandasCache = data; renderComandasByStatus(status, data); updateCounters(); }
    async function loadFilteredComandas() { const start = document.getElementById('filterStartDate').value, end = document.getElementById('filterEndDate').value, prof = document.getElementById('filterProfessional').value, client = document.getElementById('filterClient').value; let url = \`\${API_URL}/api/comandas?status=paid\`; if(start) url+=\`&start_date=\${start}\`; if(end) url+=\`&end_date=\${end}\`; if(prof) url+=\`&professional_id=\${prof}\`; if(client) url+=\`&client_id=\${client}\`; const res = await fetch(url, { headers: { 'Authorization': \`Bearer \${token}\` } }); const data = await res.json(); renderComandasByStatus('paid', data); let turl = \`\${API_URL}/api/comandas/total?\`; if(start) turl+=\`start_date=\${start}&\`; if(end) turl+=\`end_date=\${end}&\`; if(prof) turl+=\`professional_id=\${prof}&\`; if(client) turl+=\`client_id=\${client}&\`; const tr = await fetch(turl, { headers: { 'Authorization': \`Bearer \${token}\` } }); const td = await tr.json(); document.getElementById('periodTotal').innerText = \`R$ \${parseFloat(td.total).toFixed(2)}\`; }
    function updateCounters() { document.getElementById('countOpen').innerText = comandasCache.filter(c => c.status === 'open' || c.status === 'pending').length; document.getElementById('countInProgress').innerText = comandasCache.filter(c => c.status === 'in_progress').length; document.getElementById('countPaid').innerText = comandasCache.filter(c => c.status === 'paid').length; }
    function renderComandasByStatus(status, comandas) { const container = document.getElementById('comandasContainer'); if (!comandas.length) { container.innerHTML = \`<div class="col-span-full text-center py-10 text-gray-400 bg-white rounded-xl shadow">Nenhuma comanda com este status.</div>\`; return; } container.innerHTML = comandas.map(c => { let statusClass = '', statusText = ''; if (c.status === 'open' || c.status === 'pending') { statusClass = 'status-open'; statusText = 'Aguardando'; } else if (c.status === 'in_progress') { statusClass = 'status-in_progress'; statusText = 'Em Atendimento'; } else { statusClass = 'status-paid'; statusText = 'Concluído'; } let appInfo = c.appointment_date ? \`<p class="text-sm text-gray-600 mt-1"><i class="far fa-calendar-alt mr-1"></i> \${new Date(c.appointment_date).toLocaleDateString()} às \${new Date(c.appointment_date).toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'})}</p>\` : ''; return \`<div class="bg-white rounded-xl shadow p-4 border-l-8 \${c.status==='paid'?'border-green-500':c.status==='in_progress'?'border-blue-500':'border-yellow-500'} hover:shadow-lg transition"><div class="flex justify-between items-center"><span class="font-bold text-gray-700">#\${c.id}</span><span class="status-badge \${statusClass}">\${statusText}</span></div><p class="mt-2"><i class="fas fa-user text-gray-500 w-5"></i> \${c.client_name || 'N/I'}</p><p><i class="fas fa-user-tie text-gray-500 w-5"></i> \${c.professional_name}</p>\${appInfo}<p class="text-lg font-bold mt-2 text-amber-600">R$ \${parseFloat(c.final_amount || c.total_amount || 0).toFixed(2)}</p><div class="flex gap-2 mt-3"><button onclick="window.viewComandaDetails(\${c.id})" class="bg-indigo-600 text-white px-3 py-1 rounded text-sm"><i class="fas fa-eye"></i> Ver</button><button onclick="window.openEditComandaModal(\${c.id})" class="bg-purple-600 text-white px-3 py-1 rounded text-sm"><i class="fas fa-edit"></i> Editar</button>\${c.status!=='paid'?\`<button onclick="window.openPaymentModal(\${c.id}, \${parseFloat(c.final_amount || c.total_amount || 0).toFixed(2)})" class="bg-blue-600 text-white px-3 py-1 rounded text-sm"><i class="fas fa-money-bill-wave"></i> Pagar</button>\`:''}</div></div>\`; }).join(''); }
    window.viewComandaDetails = async (id) => { const res = await fetch(\`\${API_URL}/api/comandas/\${id}\`, { headers: { 'Authorization': \`Bearer \${token}\` } }); const c = await res.json(); let itemsHtml = c.items?.length ? c.items.map(i => \`<div class="flex justify-between py-1 border-b"><span>\${i.service_name} (x\${i.quantity})</span><span>R$ \${i.total_price.toFixed(2)}</span></div>\`).join('') : '<p class="text-gray-500">Nenhum serviço.</p>'; window.openModal(\`Detalhes #\${c.id}\`, \`<p><strong>Cliente:</strong> \${c.client_name}</p><p><strong>Profissional:</strong> \${c.professional_name}</p><p><strong>Status:</strong> \${c.status}</p><h4 class="font-semibold mt-4">Serviços</h4>\${itemsHtml}<div class="flex justify-between font-bold mt-2 pt-2 border-t"><span>Total:</span><span>R$ \${(c.final_amount || c.total_amount || 0).toFixed(2)}</span></div>\`, ()=>{}); document.getElementById('modalFooter').style.display = 'none'; };
    window.openEditComandaModal = async (id) => {
        const c = await fetch(\`\${API_URL}/api/comandas/\${id}\`, { headers: { 'Authorization': \`Bearer \${token}\` } }).then(r=>r.json());
        const clients = await fetch(\`\${API_URL}/api/clients\`, { headers: { 'Authorization': \`Bearer \${token}\` } }).then(r=>r.json());
        const profs = await fetch(\`\${API_URL}/api/users\`, { headers: { 'Authorization': \`Bearer \${token}\` } }).then(r=>r.json());
        const servs = await fetch(\`\${API_URL}/api/services\`, { headers: { 'Authorization': \`Bearer \${token}\` } }).then(r=>r.json());
        let itemsHtml = ''; c.items?.forEach(i => itemsHtml += \`<div class="service-item-row"><select class="flex-1">\${servs.map(s=>\`<option value="\${s.id}" data-price="\${s.price}" \${s.id===i.service_id?'selected':''}>\${s.name} - R$ \${s.price}</option>\`).join('')}</select><input type="number" value="\${i.quantity}" min="1" class="w-20"><button type="button" class="text-red-500" onclick="this.parentElement.remove(); window.updateEditTotal()"><i class="fas fa-trash"></i></button></div>\`);
        window.openModal(\`Editar Comanda #\${id}\`, \`<label>Cliente</label><select id="editClient" class="w-full border p-2 rounded">\${clients.map(cl=>\`<option value="\${cl.id}" \${cl.id===c.client_id?'selected':''}>\${cl.name}</option>\`).join('')}</select><label>Profissional</label><select id="editProf" class="w-full border p-2 rounded">\${profs.filter(p=>p.type==='professional').map(p=>\`<option value="\${p.id}" \${p.id===c.professional_id?'selected':''}>\${p.name}</option>\`).join('')}</select><label>Status</label><select id="editStatus" class="w-full border p-2 rounded"><option value="open" \${c.status==='open'?'selected':''}>Aguardando</option><option value="in_progress" \${c.status==='in_progress'?'selected':''}>Em Atendimento</option><option value="paid" \${c.status==='paid'?'selected':''}>Concluído</option></select><label>Data/Hora Agendamento</label><input type="datetime-local" id="editAppt" value="\${c.appointment_date?.slice(0,16)||''}" class="w-full border p-2 rounded"><div class="mt-4"><div class="flex justify-between"><h4>Serviços</h4><button type="button" id="addEditServiceBtn" class="text-amber-600"><i class="fas fa-plus-circle"></i> Adicionar</button></div><div id="editServicesContainer">\${itemsHtml}</div><div class="text-right mt-2">Total: R$ <span id="editTotalDisplay">0.00</span></div></div>\`, async () => {
            const rows = document.querySelectorAll('#editServicesContainer .service-item-row'); const items = [];
            rows.forEach(r => { const sel = r.querySelector('select'); const qty = r.querySelector('input'); if(sel && qty) { const opt = sel.options[sel.selectedIndex]; items.push({ service_id: parseInt(sel.value), quantity: parseInt(qty.value)||1, unit_price: parseFloat(opt.dataset.price) }); } });
            await fetch(\`\${API_URL}/api/comandas/\${id}\`, { method:'PUT', headers:{'Content-Type':'application/json','Authorization':\`Bearer \${token}\`}, body:JSON.stringify({ client_id: parseInt(document.getElementById('editClient').value), professional_id: parseInt(document.getElementById('editProf').value), status: document.getElementById('editStatus').value, appointment_date: document.getElementById('editAppt').value || null, items }) });
            window.showToast('Comanda atualizada!'); renderComandas();
        });
        window.updateEditTotal = () => { let t=0; document.querySelectorAll('#editServicesContainer .service-item-row').forEach(r=>{ const sel=r.querySelector('select'); const qty=r.querySelector('input'); if(sel&&qty) t+=parseFloat(sel.options[sel.selectedIndex].dataset.price)*(parseInt(qty.value)||0); }); document.getElementById('editTotalDisplay').innerText=t.toFixed(2); };
        document.getElementById('addEditServiceBtn').addEventListener('click', ()=>{ const div=document.createElement('div'); div.className='service-item-row'; div.innerHTML=\`<select class="flex-1">\${servs.map(s=>\`<option value="\${s.id}" data-price="\${s.price}">\${s.name} - R$ \${s.price}</option>\`).join('')}</select><input type="number" value="1" min="1" class="w-20"><button type="button" class="text-red-500" onclick="this.parentElement.remove(); window.updateEditTotal()"><i class="fas fa-trash"></i></button>\`; document.getElementById('editServicesContainer').appendChild(div); window.updateEditTotal(); });
        document.getElementById('editServicesContainer').addEventListener('change', window.updateEditTotal); window.updateEditTotal();
    };
    window.openPaymentModal = async function(comandaId, totalAmount) {
        const couponsRes = await fetch(\`\${API_URL}/api/coupons\`, { headers: { 'Authorization': \`Bearer \${token}\` } }); const coupons = await couponsRes.json();
        const validCoupons = coupons.filter(c => c.active && (c.valid_until === null || new Date(c.valid_until) >= new Date()) && c.used_count < c.usage_limit);
        let selectedMethod = null, cashReceived = 0, selectedCoupon = null, discountAmount = 0;
        const getCurrentTotal = () => totalAmount - discountAmount;
        window.openModal('Pagamento', \`<div id="paymentContainer"><p class="font-bold text-xl mb-3">Total: R$ <span id="origTotal">\${totalAmount.toFixed(2)}</span></p><div class="mb-4"><label class="block font-medium mb-2">Forma de pagamento:</label><div class="flex flex-wrap gap-2"><button type="button" data-method="Dinheiro" class="payment-method-btn">Dinheiro</button><button type="button" data-method="Pix" class="payment-method-btn">Pix</button><button type="button" data-method="Débito" class="payment-method-btn">Débito</button><button type="button" data-method="Crédito" class="payment-method-btn">Crédito</button></div></div><div class="mb-4"><label class="block font-medium mb-2">Cupom de desconto (opcional):</label><select id="couponSelect" class="w-full border p-2 rounded-lg"><option value="">Nenhum cupom</option>\${validCoupons.map(c => \`<option value="\${c.id}" data-discount="\${c.discount_value}">\${c.code} - \${c.discount_value}% de desconto</option>\`).join('')}</select><p id="couponMessage" class="text-sm mt-1"></p></div><div id="paymentDetails" class="mt-4"></div><div class="flex justify-between items-center mt-4 p-3 bg-gray-100 rounded-lg"><span class="font-semibold">Valor final:</span><span class="text-xl font-bold text-green-600" id="finalTotalDisplay">R$ \${totalAmount.toFixed(2)}</span></div><button type="button" id="finalizePaymentBtn" class="bg-green-600 text-white px-4 py-2 rounded-lg mt-4 w-full shadow hover:bg-green-700">Concluir Pagamento</button></div>\`, null);
        document.getElementById('modalFooter').style.display = 'none';
        document.getElementById('couponSelect').addEventListener('change', (e) => {
            const opt = e.target.selectedOptions[0];
            if (opt.value) { selectedCoupon = { id: opt.value, discount_value: parseFloat(opt.dataset.discount) }; discountAmount = (totalAmount * selectedCoupon.discount_value) / 100; document.getElementById('couponMessage').innerHTML = \`<span class="text-green-600">Cupom aplicado! Desconto: \${selectedCoupon.discount_value}% (R$ \${discountAmount.toFixed(2)})</span>\`; }
            else { selectedCoupon = null; discountAmount = 0; document.getElementById('couponMessage').innerHTML = ''; }
            document.getElementById('finalTotalDisplay').innerText = \`R$ \${getCurrentTotal().toFixed(2)}\`;
            if (selectedMethod === 'Dinheiro') { const inp = document.getElementById('cashAmount'); if (inp) { const rec = parseFloat(inp.value) || 0; const curT = getCurrentTotal(); document.getElementById('changeDisplay').innerText = rec >= curT ? \`Troco: R$ \${(rec-curT).toFixed(2)}\` : \`Faltam: R$ \${(curT-rec).toFixed(2)}\`; } }
        });
        document.querySelectorAll('[data-method]').forEach(btn => btn.addEventListener('click', (e) => {
            document.querySelectorAll('[data-method]').forEach(b => b.classList.remove('selected')); btn.classList.add('selected'); selectedMethod = btn.dataset.method;
            const det = document.getElementById('paymentDetails'), cur = getCurrentTotal();
            if (selectedMethod === 'Dinheiro') { det.innerHTML = \`<label class="block mt-2">Valor recebido (R$)</label><input type="number" id="cashAmount" step="0.01" class="w-full border p-2 rounded"><p id="changeDisplay" class="mt-2 text-sm"></p>\`; document.getElementById('cashAmount').addEventListener('input', () => { const rec = parseFloat(document.getElementById('cashAmount').value)||0; cashReceived = rec; const curT = getCurrentTotal(); document.getElementById('changeDisplay').innerText = rec >= curT ? \`Troco: R$ \${(rec-curT).toFixed(2)}\` : \`Faltam: R$ \${(curT-rec).toFixed(2)}\`; }); }
            else if (selectedMethod === 'Crédito') det.innerHTML = \`<label class="block mt-2">Parcelamento:</label><select id="installments" class="w-full border p-2 rounded"><option value="1">À vista</option><option value="2">2x</option><option value="3">3x</option><option value="4">4x</option><option value="5">5x</option><option value="6">6x</option></select>\`;
            else det.innerHTML = \`<p class="text-gray-700">Valor a pagar: R$ \${cur.toFixed(2)}</p>\`;
        }));
        document.getElementById('finalizePaymentBtn').addEventListener('click', async () => {
            if(!selectedMethod) return alert('Selecione a forma de pagamento.');
            const final = getCurrentTotal(); let desc = selectedMethod;
            if(selectedMethod === 'Dinheiro'){ if(cashReceived < final) return alert(\`Faltam R$ \${(final-cashReceived).toFixed(2)}\`); desc = \`Dinheiro (recebido: R$ \${cashReceived.toFixed(2)}, troco: R$ \${(cashReceived-final).toFixed(2)})\`; }
            else if(selectedMethod === 'Crédito'){ const inst = document.getElementById('installments'); if(inst) desc = \`Crédito \${inst.value}x\`; }
            const payload = { amount: final, payment_method: desc }; if(selectedCoupon){ payload.coupon_id = selectedCoupon.id; payload.discount_amount = discountAmount; }
            await fetch(\`\${API_URL}/api/comandas/\${comandaId}/pay\`, { method:'POST', headers:{'Content-Type':'application/json','Authorization':\`Bearer \${token}\`}, body:JSON.stringify(payload) });
            await fetch(\`\${API_URL}/api/comandas/\${comandaId}/status\`, { method:'PUT', headers:{'Content-Type':'application/json','Authorization':\`Bearer \${token}\`}, body:JSON.stringify({status:'paid'}) });
            window.showToast('Pagamento realizado!'); window.closeModal(); renderComandas(); if(document.getElementById('revenuePeriod')) updateDashboard();
        });
    };
    window.showAddComandaModal = async () => {
        const clients = await fetch(\`\${API_URL}/api/clients\`, { headers: { 'Authorization': \`Bearer \${token}\` } }).then(r=>r.json());
        const profs = await fetch(\`\${API_URL}/api/users\`, { headers: { 'Authorization': \`Bearer \${token}\` } }).then(r=>r.json());
        const servs = await fetch(\`\${API_URL}/api/services\`, { headers: { 'Authorization': \`Bearer \${token}\` } }).then(r=>r.json());
        window.openModal('Nova Comanda', \`<label>Cliente</label><select id="newClient" class="w-full border p-2 rounded">\${clients.map(c=>\`<option value="\${c.id}">\${c.name}</option>\`).join('')}</select><label>Profissional</label><select id="newProf" class="w-full border p-2 rounded">\${profs.filter(p=>p.type==='professional').map(p=>\`<option value="\${p.id}">\${p.name}</option>\`).join('')}</select><label>Data/Hora (opcional)</label><input type="datetime-local" id="newAppt" class="w-full border p-2 rounded"><div class="mt-4"><div class="flex justify-between"><h4>Serviços</h4><button type="button" id="addNewServiceBtn" class="text-amber-600"><i class="fas fa-plus-circle"></i> Adicionar</button></div><div id="newServicesContainer"></div><div class="text-right mt-2">Total: R$ <span id="newTotalDisplay">0.00</span></div></div>\`, async () => {
            const rows = document.querySelectorAll('#newServicesContainer .service-item-row'); const items = [];
            rows.forEach(r => { const sel = r.querySelector('select'); const qty = r.querySelector('input'); if(sel && qty) { const opt = sel.options[sel.selectedIndex]; items.push({ service_id: parseInt(sel.value), quantity: parseInt(qty.value)||1, unit_price: parseFloat(opt.dataset.price) }); } });
            await fetch(\`\${API_URL}/api/comandas\`, { method:'POST', headers:{'Content-Type':'application/json','Authorization':\`Bearer \${token}\`}, body:JSON.stringify({ client_id: parseInt(document.getElementById('newClient').value), professional_id: parseInt(document.getElementById('newProf').value), items, status:'open', appointment_date: document.getElementById('newAppt').value || null }) });
            window.showToast('Comanda criada!'); renderComandas();
        });
        window.updateNewTotal = () => { let t=0; document.querySelectorAll('#newServicesContainer .service-item-row').forEach(r=>{ const sel=r.querySelector('select'); const qty=r.querySelector('input'); if(sel&&qty) t+=parseFloat(sel.options[sel.selectedIndex].dataset.price)*(parseInt(qty.value)||0); }); document.getElementById('newTotalDisplay').innerText=t.toFixed(2); };
        const addRow = () => { const d=document.createElement('div'); d.className='service-item-row'; d.innerHTML=\`<select class="flex-1">\${servs.map(s=>\`<option value="\${s.id}" data-price="\${s.price}">\${s.name} - R$ \${s.price}</option>\`).join('')}</select><input type="number" value="1" min="1" class="w-20"><button type="button" class="text-red-500" onclick="this.parentElement.remove(); window.updateNewTotal()"><i class="fas fa-trash"></i></button>\`; document.getElementById('newServicesContainer').appendChild(d); window.updateNewTotal(); };
        document.getElementById('addNewServiceBtn').addEventListener('click', addRow); addRow();
    };

    // Demais funções (agenda, clientes, serviços, etc.) mantidas conforme código anterior funcional.
    // O módulo financeiro completo está definido abaixo, com as globais corrigidas.

    // ==================== MÓDULO FINANCEIRO CORRIGIDO ====================
    async function renderFinanceiro() {
        if (currentUser?.type !== 'admin' && currentUser?.type !== 'super_admin') { pageContent.innerHTML = '<div class="bg-white p-4 rounded shadow">Acesso restrito a administradores.</div>'; return; }
        pageTitle.innerText = 'Financeiro';
        pageContent.innerHTML = \`<div class="mb-4 flex border-b"><button class="finance-tab px-4 py-2 font-medium tab-active" data-tab="dashboard">Dashboard</button><button class="finance-tab px-4 py-2 font-medium" data-tab="payable">Contas a Pagar</button><button class="finance-tab px-4 py-2 font-medium" data-tab="receivable">Contas a Receber</button><button class="finance-tab px-4 py-2 font-medium" data-tab="categories">Categorias</button></div><div id="financeTabContent"></div>\`;
        const tabs = document.querySelectorAll('.finance-tab'); const contentDiv = document.getElementById('financeTabContent');
        async function loadTab(tabName) {
            switch(tabName) {
                case 'dashboard': await renderFinanceDashboard(contentDiv); break;
                case 'payable': await renderAccounts(contentDiv, 'payable', 'Contas a Pagar'); break;
                case 'receivable': await renderAccounts(contentDiv, 'receivable', 'Contas a Receber'); break;
                case 'categories': await renderCategories(contentDiv); break;
            }
        }
        tabs.forEach(tab => { tab.addEventListener('click', async (e) => { tabs.forEach(t => t.classList.remove('tab-active')); tab.classList.add('tab-active'); await loadTab(tab.dataset.tab); }); });
        await loadTab('dashboard');
    }

    async function renderFinanceDashboard(container) {
        const today = new Date().toISOString().slice(0,10), firstDay = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().slice(0,10);
        container.innerHTML = \`<div class="bg-white rounded-xl shadow p-4 mb-6"><div class="flex gap-3 items-end"><div><label class="text-sm">Data Início</label><input type="date" id="finStartDate" value="\${firstDay}" class="border p-2 rounded"></div><div><label class="text-sm">Data Fim</label><input type="date" id="finEndDate" value="\${today}" class="border p-2 rounded"></div><button id="loadFinanceSummary" class="bg-amber-600 text-white px-4 py-2 rounded">Atualizar</button></div></div><div class="grid grid-cols-1 md:grid-cols-4 gap-4 mb-6"><div class="bg-white p-4 rounded-xl shadow"><h3 class="text-gray-500">Receitas (Recebido)</h3><p id="totalIncome" class="text-2xl font-bold text-green-600">R$ 0,00</p></div><div class="bg-white p-4 rounded-xl shadow"><h3 class="text-gray-500">Despesas (Pagas)</h3><p id="totalExpenses" class="text-2xl font-bold text-red-600">R$ 0,00</p></div><div class="bg-white p-4 rounded-xl shadow"><h3 class="text-gray-500">A Receber</h3><p id="pendingIncome" class="text-2xl font-bold text-blue-600">R$ 0,00</p></div><div class="bg-white p-4 rounded-xl shadow"><h3 class="text-gray-500">A Pagar</h3><p id="pendingExpenses" class="text-2xl font-bold text-orange-600">R$ 0,00</p></div></div><div class="grid grid-cols-1 lg:grid-cols-2 gap-6"><div class="bg-white p-4 rounded-xl shadow"><h3 class="font-bold mb-2">Receitas vs Despesas (Mês a Mês)</h3><canvas id="monthlyChart" height="200"></canvas></div><div class="bg-white p-4 rounded-xl shadow"><h3 class="font-bold mb-2">Distribuição de Despesas</h3><canvas id="expenseChart" height="200"></canvas></div></div>\`;
        let monthlyChart = null, expenseChart = null;
        async function loadSummary() {
            const start = document.getElementById('finStartDate').value, end = document.getElementById('finEndDate').value;
            const res = await fetch(\`\${API_URL}/api/financial/summary?start_date=\${start}&end_date=\${end}\`, { headers: { 'Authorization': \`Bearer \${token}\` } }); const data = await res.json();
            document.getElementById('totalIncome').innerText = \`R$ \${(data.total_income_received || 0).toFixed(2)}\`; document.getElementById('totalExpenses').innerText = \`R$ \${(data.total_expenses_paid || 0).toFixed(2)}\`; document.getElementById('pendingIncome').innerText = \`R$ \${(data.total_income_pending || 0).toFixed(2)}\`; document.getElementById('pendingExpenses').innerText = \`R$ \${(data.total_expenses_pending || 0).toFixed(2)}\`;
            const monthRes = await fetch(\`\${API_URL}/api/financial/monthly-comparison?year=\${new Date().getFullYear()}\`, { headers: { 'Authorization': \`Bearer \${token}\` } }); const monthData = await monthRes.json();
            const months = ['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez']; const incomeData = Array(12).fill(0), expenseData = Array(12).fill(0);
            monthData.forEach(d => { const idx = parseInt(d.month)-1; incomeData[idx] = d.income||0; expenseData[idx] = d.expenses||0; });
            if (monthlyChart) monthlyChart.destroy(); monthlyChart = new Chart(document.getElementById('monthlyChart'), { type: 'bar', data: { labels: months, datasets: [ { label: 'Receitas (R$)', data: incomeData, backgroundColor: '#10b981' }, { label: 'Despesas (R$)', data: expenseData, backgroundColor: '#ef4444' } ] } });
            const catRes = await fetch(\`\${API_URL}/api/financial/accounts?type=payable&status=paid&start_date=\${start}&end_date=\${end}\`, { headers: { 'Authorization': \`Bearer \${token}\` } }); const accounts = await catRes.json(); const catMap = {};
            accounts.forEach(a => { const cat = a.category_name || 'Sem categoria'; catMap[cat] = (catMap[cat]||0) + a.amount; }); const catLabels = Object.keys(catMap), catValues = Object.values(catMap);
            if (expenseChart) expenseChart.destroy(); expenseChart = new Chart(document.getElementById('expenseChart'), { type: 'doughnut', data: { labels: catLabels, datasets: [{ data: catValues, backgroundColor: ['#f59e0b','#3b82f6','#10b981','#ef4444','#8b5cf6'] }] } });
        }
        document.getElementById('loadFinanceSummary').addEventListener('click', loadSummary); await loadSummary();
    }

    async function renderAccounts(container, type, title) {
        const today = new Date().toISOString().slice(0,10), firstDay = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().slice(0,10);
        container.innerHTML = \`<div class="mb-4 flex justify-between items-center"><h3 class="text-xl font-bold">\${title}</h3><button id="addAccountBtn" class="bg-amber-600 text-white px-4 py-2 rounded"><i class="fas fa-plus mr-1"></i> Nova Conta</button></div><div class="bg-white rounded-xl shadow p-4 mb-4"><div class="grid grid-cols-1 md:grid-cols-4 gap-3 items-end"><div><label class="text-sm">Status</label><select id="filterStatus" class="w-full border p-2 rounded"><option value="">Todos</option><option value="pending">Pendente</option><option value="paid">Pago/Recebido</option><option value="overdue">Vencido</option></select></div><div><label class="text-sm">Data Início</label><input type="date" id="filterStartDate" value="\${firstDay}" class="w-full border p-2 rounded"></div><div><label class="text-sm">Data Fim</label><input type="date" id="filterEndDate" value="\${today}" class="w-full border p-2 rounded"></div><button id="applyFilterBtn" class="bg-blue-600 text-white px-4 py-2 rounded"><i class="fas fa-filter mr-1"></i> Filtrar</button></div></div><div id="accountsList" class="bg-white rounded-xl shadow overflow-x-auto"></div>\`;
        const accountsList = document.getElementById('accountsList');
        async function loadAccounts() {
            const status = document.getElementById('filterStatus').value, start = document.getElementById('filterStartDate').value, end = document.getElementById('filterEndDate').value;
            let url = \`\${API_URL}/api/financial/accounts?type=\${type}\`; if (status) url += \`&status=\${status}\`; if (start && end) url += \`&start_date=\${start}&end_date=\${end}\`;
            const res = await fetch(url, { headers: { 'Authorization': \`Bearer \${token}\` } }); const accounts = await res.json();
            if (!accounts.length) { accountsList.innerHTML = '<p class="p-4 text-gray-500">Nenhuma conta encontrada.</p>'; return; }
            let html = \`<table class="min-w-full"><thead class="bg-gray-100"><tr><th class="p-3 text-left">Descrição</th><th class="p-3 text-left">Categoria</th><th class="p-3 text-right">Valor</th><th class="p-3 text-left">Vencimento</th><th class="p-3 text-left">Status</th><th class="p-3 text-left">Forma Pagamento</th><th class="p-3 text-left">Ações</th></tr></thead><tbody>\`;
            accounts.forEach(a => {
                const statusMap = { 'pending':'Pendente', 'paid':type==='payable'?'Pago':'Recebido', 'overdue':'Vencido', 'cancelled':'Cancelado' };
                const statusClass = { 'pending':'bg-yellow-100 text-yellow-800', 'paid':'bg-green-100 text-green-800', 'overdue':'bg-red-100 text-red-800', 'cancelled':'bg-gray-100 text-gray-800' };
                const dueDate = new Date(a.due_date).toLocaleDateString();
                html += \`<tr class="border-b hover:bg-gray-50"><td class="p-3">\${a.description}</td><td class="p-3">\${a.category_name || '-'}</td><td class="p-3 text-right font-medium">R$ \${parseFloat(a.amount).toFixed(2)}</td><td class="p-3">\${dueDate}</td><td class="p-3"><span class="px-2 py-1 rounded-full text-xs font-semibold \${statusClass[a.status]||'bg-gray-100'}">\${statusMap[a.status]||a.status}</span></td><td class="p-3">\${a.payment_method || '-'}</td><td class="p-3">\${a.status !== 'paid' && a.status !== 'cancelled' ? \`<button onclick="window.payAccount(\${a.id}, '\${type}', \${a.amount})" class="text-green-600 mr-2"><i class="fas fa-check-circle"></i> \${type==='payable'?'Pagar':'Receber'}</button>\` : ''}<button onclick="window.editAccount(\${a.id}, '\${type}')" class="text-blue-600 mr-2"><i class="fas fa-edit"></i></button><button onclick="window.deleteAccount(\${a.id})" class="text-red-600"><i class="fas fa-trash"></i></button></td></tr>\`;
            });
            html += \`</tbody></table>\`; accountsList.innerHTML = html;
        }
        document.getElementById('applyFilterBtn').addEventListener('click', loadAccounts);
        document.getElementById('addAccountBtn').addEventListener('click', () => window.showAccountModal(null, type));
        await loadAccounts();
    }

    // Funções globais do financeiro (definidas uma única vez)
    window.payAccount = async function(id, accType, amount) {
        const title = accType === 'payable' ? 'Pagar Conta' : 'Receber Conta';
        const fields = \`<p class="mb-2">Valor: <strong>R$ \${amount.toFixed(2)}</strong></p><label class="block mt-2">Forma de Pagamento*</label><select id="payMethod" class="w-full border p-2 rounded" required><option value="">Selecione</option><option value="Dinheiro">Dinheiro</option><option value="Pix">Pix</option><option value="Cartão">Cartão</option><option value="Boleto">Boleto</option></select><label class="block mt-2">Data do Pagamento*</label><input type="date" id="payDate" class="w-full border p-2 rounded" value="\${new Date().toISOString().slice(0,10)}\" required>\`;
        window.openModal(title, fields, async () => {
            const method = document.getElementById('payMethod').value, payDate = document.getElementById('payDate').value;
            if (!method) return alert('Selecione a forma de pagamento');
            await fetch(\`\${API_URL}/api/financial/accounts/\${id}/toggle-status\`, { method: 'PUT', headers: { 'Content-Type': 'application/json', 'Authorization': \`Bearer \${token}\` }, body: JSON.stringify({ status: 'paid', payment_date: payDate, payment_method: method }) });
            window.showToast(\`Conta \${accType==='payable'?'paga':'recebida'}!\`); renderFinanceiro();
        });
    };
    window.editAccount = async function(id, accType) {
        const res = await fetch(\`\${API_URL}/api/financial/accounts?type=\${accType}\`, { headers: { 'Authorization': \`Bearer \${token}\` } });
        const accounts = await res.json(); const account = accounts.find(a => a.id === id);
        if (account) window.showAccountModal(account, accType);
    };
    window.deleteAccount = async function(id) {
        if (!confirm('Excluir esta conta?')) return;
        await fetch(\`\${API_URL}/api/financial/accounts/\${id}\`, { method: 'DELETE', headers: { 'Authorization': \`Bearer \${token}\` } });
        window.showToast('Conta excluída!'); renderFinanceiro();
    };
    window.showAccountModal = async function(account, type) {
        const categoriesRes = await fetch(\`\${API_URL}/api/financial/categories\`, { headers: { 'Authorization': \`Bearer \${token}\` } }); const categories = await categoriesRes.json();
        const filteredCats = categories.filter(c => c.type === (type === 'payable' ? 'expense' : 'income'));
        const title = account ? 'Editar Conta' : 'Nova Conta';
        const fields = \`<label class="block mt-2">Descrição*</label><input type="text" id="accDesc" class="w-full border p-2 rounded" value="\${account?.description || ''}" required><label class="block mt-2">Categoria</label><select id="accCategory" class="w-full border p-2 rounded"><option value="">Selecione</option>\${filteredCats.map(c => \`<option value="\${c.id}" \${account?.category_id === c.id ? 'selected' : ''}>\${c.name}</option>\`).join('')}</select><label class="block mt-2">Valor (R$)*</label><input type="number" step="0.01" id="accAmount" class="w-full border p-2 rounded" value="\${account?.amount || ''}" required><label class="block mt-2">Data de Vencimento*</label><input type="date" id="accDueDate" class="w-full border p-2 rounded" value="\${account?.due_date || ''}" required><label class="block mt-2">Observações</label><textarea id="accNotes" class="w-full border p-2 rounded" rows="2">\${account?.notes || ''}</textarea>\${account ? \`<label class="block mt-2">Status</label><select id="accStatus" class="w-full border p-2 rounded"><option value="pending" \${account.status==='pending'?'selected':''}>Pendente</option><option value="paid" \${account.status==='paid'?'selected':''}>Pago/Recebido</option><option value="cancelled" \${account.status==='cancelled'?'selected':''}>Cancelado</option></select><label class="block mt-2">Data de Pagamento</label><input type="date" id="accPaymentDate" class="w-full border p-2 rounded" value="\${account?.payment_date || ''}\"><label class="block mt-2">Forma de Pagamento</label><input type="text" id="accPaymentMethod" class="w-full border p-2 rounded" value="\${account?.payment_method || ''}\">\` : ''}\`;
        window.openModal(title, fields, async () => {
            const data = { category_id: document.getElementById('accCategory').value || null, description: document.getElementById('accDesc').value, amount: parseFloat(document.getElementById('accAmount').value), due_date: document.getElementById('accDueDate').value, type: type, notes: document.getElementById('accNotes').value };
            if (account) { data.status = document.getElementById('accStatus').value; data.payment_date = document.getElementById('accPaymentDate').value || null; data.payment_method = document.getElementById('accPaymentMethod').value || null; }
            const url = account ? \`\${API_URL}/api/financial/accounts/\${account.id}\` : \`\${API_URL}/api/financial/accounts\`; const method = account ? 'PUT' : 'POST';
            const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json', 'Authorization': \`Bearer \${token}\` }, body: JSON.stringify(data) });
            if (res.ok) { window.showToast(account ? 'Conta atualizada!' : 'Conta criada!'); renderFinanceiro(); }
        });
    };
    window.editCategory = async function(id) {
        const res = await fetch(\`\${API_URL}/api/financial/categories\`, { headers: { 'Authorization': \`Bearer \${token}\` } });
        const categories = await res.json(); const cat = categories.find(c => c.id === id);
        if (cat) window.showCategoryModal(cat);
    };
    window.deleteCategory = async function(id) {
        if (!confirm('Excluir esta categoria?')) return;
        await fetch(\`\${API_URL}/api/financial/categories/\${id}\`, { method: 'DELETE', headers: { 'Authorization': \`Bearer \${token}\` } });
        window.showToast('Categoria excluída!'); renderFinanceiro();
    };
    window.showCategoryModal = function(category) {
        const title = category ? 'Editar Categoria' : 'Nova Categoria';
        const fields = \`<label class="block mt-2">Nome*</label><input type="text" id="catName" class="w-full border p-2 rounded" value="\${category?.name || ''}" required><label class="block mt-2">Tipo*</label><select id="catType" class="w-full border p-2 rounded"><option value="expense" \${category?.type === 'expense' ? 'selected' : ''}>Despesa</option><option value="income" \${category?.type === 'income' ? 'selected' : ''}>Receita</option></select>\`;
        window.openModal(title, fields, async () => {
            const data = { name: document.getElementById('catName').value, type: document.getElementById('catType').value };
            if (!data.name) return alert('Nome obrigatório');
            const url = category ? \`\${API_URL}/api/financial/categories/\${category.id}\` : \`\${API_URL}/api/financial/categories\`; const method = category ? 'PUT' : 'POST';
            const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json', 'Authorization': \`Bearer \${token}\` }, body: JSON.stringify(data) });
            if (res.ok) { window.showToast(category ? 'Categoria atualizada!' : 'Categoria criada!'); renderFinanceiro(); }
        });
    };
    async function renderCategories(container) {
        container.innerHTML = \`<div class="mb-4 flex justify-between items-center"><h3 class="text-xl font-bold">Categorias Financeiras</h3><button id="addCategoryBtn" class="bg-amber-600 text-white px-4 py-2 rounded"><i class="fas fa-plus mr-1"></i> Nova Categoria</button></div><div id="categoriesList" class="bg-white rounded-xl shadow overflow-x-auto"></div>\`;
        async function loadCategories() {
            const res = await fetch(\`\${API_URL}/api/financial/categories\`, { headers: { 'Authorization': \`Bearer \${token}\` } }); const categories = await res.json();
            const list = document.getElementById('categoriesList');
            if (!categories.length) { list.innerHTML = '<p class="p-4 text-gray-500">Nenhuma categoria cadastrada.</p>'; return; }
            let html = \`<table class="min-w-full"><thead class="bg-gray-100"><tr><th class="p-3 text-left">Nome</th><th class="p-3 text-left">Tipo</th><th class="p-3 text-left">Ações</th></tr></thead><tbody>\`;
            categories.forEach(c => { html += \`<tr class="border-b"><td class="p-3">\${c.name}</td><td class="p-3">\${c.type === 'expense' ? 'Despesa' : 'Receita'}</td><td class="p-3"><button onclick="window.editCategory(\${c.id})" class="text-blue-600 mr-2"><i class="fas fa-edit"></i></button><button onclick="window.deleteCategory(\${c.id})" class="text-red-600"><i class="fas fa-trash"></i></button></td></tr>\`; });
            html += \`</tbody></table>\`; list.innerHTML = html;
        }
        document.getElementById('addCategoryBtn').addEventListener('click', () => window.showCategoryModal());
        await loadCategories();
    }

    // ==================== PAINEL ADMIN ====================
    async function renderAdminPanel() {
        if (currentUser.type !== 'super_admin') { pageContent.innerHTML = '<div class="bg-white p-4 rounded shadow">Acesso restrito.</div>'; return; }
        pageTitle.innerText = 'Painel Administrativo';
        const statsRes = await fetch(\`\${API_URL}/api/admin/stats\`, { headers: { 'Authorization': \`Bearer \${token}\` } }); const stats = await statsRes.json();
        pageContent.innerHTML = \`<div class="space-y-6"><div class="grid grid-cols-1 md:grid-cols-4 gap-4"><div class="bg-white p-4 rounded-xl shadow"><h3 class="text-gray-500">Total Empresas</h3><p class="text-2xl font-bold">\${stats.total}</p></div><div class="bg-white p-4 rounded-xl shadow"><h3 class="text-gray-500">Ativas</h3><p class="text-2xl font-bold text-green-600">\${stats.active}</p></div><div class="bg-white p-4 rounded-xl shadow"><h3 class="text-gray-500">Expirando/Bloqueadas</h3><p class="text-2xl font-bold text-red-600">\${stats.expired + stats.blocked}</p></div><div class="bg-white p-4 rounded-xl shadow"><h3 class="text-gray-500">Faturamento Total</h3><p class="text-2xl font-bold">R$ \${stats.revenue.toFixed(2)}</p></div></div><div class="bg-white rounded-xl shadow overflow-hidden"><div class="border-b flex"><button class="admin-tab px-4 py-2 font-medium tab-active" data-tab="companies">Empresas</button><button class="admin-tab px-4 py-2 font-medium" data-tab="users">Usuários</button><button class="admin-tab px-4 py-2 font-medium" data-tab="licenses">Licenças</button><button class="admin-tab px-4 py-2 font-medium" data-tab="backup">Backup/Restore</button></div><div id="adminTabContent" class="p-4"></div></div></div>\`;
        const tabs = document.querySelectorAll('.admin-tab');
        tabs.forEach(tab => tab.addEventListener('click', async (e) => {
            tabs.forEach(t => t.classList.remove('tab-active')); tab.classList.add('tab-active');
            const tabName = tab.dataset.tab;
            if (tabName === 'companies') await loadCompaniesTab();
            else if (tabName === 'users') await loadUsersTab();
            else if (tabName === 'licenses') await loadLicensesTab();
            else if (tabName === 'backup') loadBackupTab();
        }));
        await loadCompaniesTab();
        async function loadCompaniesTab() {
            const res = await fetch(\`\${API_URL}/api/admin/companies\`, { headers: { 'Authorization': \`Bearer \${token}\` } }); const companies = await res.json();
            let html = \`<button id="showAddCompanyBtn" class="mb-4 bg-green-600 text-white px-4 py-2 rounded">+ Nova Empresa</button><table class="w-full text-sm"><thead><tr><th>ID</th><th>Razão Social</th><th>CNPJ/CPF</th><th>Status</th><th>Ações</th></tr></thead><tbody>\`;
            companies.forEach(c => { html += \`<tr><td>\${c.id}</td><td>\${c.razao_social}</td><td>\${c.cnpj_cpf}</td><td>\${c.status}</td><td><button data-edit-company="\${c.id}" class="text-blue-600 mr-2">Editar</button><button data-delete-company="\${c.id}" class="text-red-600 mr-2">Excluir</button><button data-license-company="\${c.id}" class="text-amber-600">Licença</button></td></tr>\`; });
            html += \`</tbody></table>\`; document.getElementById('adminTabContent').innerHTML = html;
            document.getElementById('showAddCompanyBtn').addEventListener('click', window.showAddCompanyModal);
            document.querySelectorAll('[data-edit-company]').forEach(btn => btn.addEventListener('click', () => window.editCompany(btn.dataset.editCompany)));
            document.querySelectorAll('[data-delete-company]').forEach(btn => btn.addEventListener('click', () => window.deleteCompany(btn.dataset.deleteCompany)));
            document.querySelectorAll('[data-license-company]').forEach(btn => btn.addEventListener('click', () => window.manageLicense(btn.dataset.licenseCompany)));
        }
        async function loadUsersTab() {
            const [usersRes, companiesRes] = await Promise.all([ fetch(\`\${API_URL}/api/admin/users\`, { headers: { 'Authorization': \`Bearer \${token}\` } }), fetch(\`\${API_URL}/api/admin/companies\`, { headers: { 'Authorization': \`Bearer \${token}\` } }) ]);
            const users = await usersRes.json(); const companies = await companiesRes.json();
            let html = \`<button id="showAddUserBtn" class="mb-4 bg-green-600 text-white px-4 py-2 rounded">+ Novo Usuário</button><table class="w-full text-sm"><thead><tr><th>Nome</th><th>Email</th><th>Tipo</th><th>Empresas</th><th>Ações</th></tr></thead><tbody>\`;
            users.forEach(u => { html += \`<tr><td>\${u.name}</td><td>\${u.email}</td><td>\${u.type}</td><td>\${u.companies || ''}</td><td><button data-edit-user="\${u.id}" class="text-blue-600 mr-2">Editar</button><button data-delete-user="\${u.id}" class="text-red-600">Excluir</button></td></tr>\`; });
            html += \`</tbody></table>\`; document.getElementById('adminTabContent').innerHTML = html;
            document.getElementById('showAddUserBtn').addEventListener('click', () => window.showAddUserModal(companies));
            document.querySelectorAll('[data-edit-user]').forEach(btn => btn.addEventListener('click', () => window.editUser(btn.dataset.editUser)));
            document.querySelectorAll('[data-delete-user]').forEach(btn => btn.addEventListener('click', () => window.deleteUser(btn.dataset.deleteUser)));
        }
        async function loadLicensesTab() {
            const companiesRes = await fetch(\`\${API_URL}/api/admin/companies\`, { headers: { 'Authorization': \`Bearer \${token}\` } }); const companies = await companiesRes.json();
            let html = \`<label>Selecione a Empresa:</label><select id="licenseCompanySelect" class="border p-2 rounded mb-4">\${companies.map(c=>\`<option value="\${c.id}">\${c.nome_fantasia||c.razao_social}</option>\`).join('')}</select><button id="loadLicensesBtn" class="bg-blue-600 text-white px-4 py-2 rounded ml-2">Carregar</button><button id="showAddLicenseBtn" class="bg-green-600 text-white px-4 py-2 rounded ml-2">Nova Licença</button><div id="licensesList" class="mt-4"></div>\`;
            document.getElementById('adminTabContent').innerHTML = html;
            document.getElementById('loadLicensesBtn').addEventListener('click', async () => {
                const cid = document.getElementById('licenseCompanySelect').value; const res = await fetch(\`\${API_URL}/api/admin/licenses/\${cid}\`, { headers: { 'Authorization': \`Bearer \${token}\` } }); const licenses = await res.json();
                let list = \`<table class="w-full"><tr><th>Plano</th><th>Dias</th><th>Início</th><th>Fim</th><th>Valor</th></tr>\`;
                licenses.forEach(l => list += \`<tr><td>\${l.plan_name}</td><td>\${l.license_days}</td><td>\${l.start_date}</td><td>\${l.end_date}</td><td>R$ \${l.amount_paid}</td></tr>\`);
                list += \`</table>\`; document.getElementById('licensesList').innerHTML = list;
            });
            document.getElementById('showAddLicenseBtn').addEventListener('click', () => window.showAddLicenseModal(document.getElementById('licenseCompanySelect').value));
        }
        function loadBackupTab() {
            const html = \`<div class="space-y-4"><div><h3 class="font-semibold mb-2">Backup por Empresa</h3><select id="backupCompanySelect" class="border p-2 rounded"></select><button id="downloadBackupBtn" class="bg-blue-600 text-white px-4 py-2 rounded ml-2">Baixar Backup</button></div><div><h3 class="font-semibold mb-2">Restaurar Backup</h3><input type="file" id="restoreFile" accept=".db" class="border p-2 rounded"><button id="restoreBtn" class="bg-amber-600 text-white px-4 py-2 rounded ml-2">Restaurar</button></div></div>\`;
            document.getElementById('adminTabContent').innerHTML = html;
            fetch(\`\${API_URL}/api/admin/companies\`, { headers: { 'Authorization': \`Bearer \${token}\` } }).then(r=>r.json()).then(companies => { const sel = document.getElementById('backupCompanySelect'); companies.forEach(c => sel.innerHTML += \`<option value="\${c.id}">\${c.nome_fantasia||c.razao_social}</option>\`); });
            document.getElementById('downloadBackupBtn').addEventListener('click', () => { const cid = document.getElementById('backupCompanySelect').value; window.open(\`\${API_URL}/api/admin/backup/\${cid}?token=\${token}\`); });
            document.getElementById('restoreBtn').addEventListener('click', async () => { const file = document.getElementById('restoreFile').files[0]; if(!file) return; const fd = new FormData(); fd.append('backup', file); await fetch(\`\${API_URL}/api/admin/restore\`, { method:'POST', headers:{'Authorization':\`Bearer \${token}\`}, body:fd }); window.showToast('Backup restaurado. Reinicie o servidor.'); });
        }
    }

    // Inicialização
    if(token) verifyTokenAndLoadApp();
})();
</script></body></html>`);
});

app.listen(PORT, '0.0.0.0', () => console.log(`🚀 Servidor rodando na porta ${PORT}`));