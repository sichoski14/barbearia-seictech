const sqlite3 = require('sqlite3').verbose();
const bcrypt = require('bcrypt');
const path = require('path');

const db = new sqlite3.Database(path.join(__dirname, 'barbearia.db'));

// Schema dividido em partes para melhor controle de erros
const tables = [
  // users
  `CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT UNIQUE NOT NULL,
    password TEXT NOT NULL,
    type TEXT CHECK(type IN ('super_admin', 'admin', 'professional')) DEFAULT 'professional',
    commission_type TEXT CHECK(commission_type IN ('percentage', 'fixed')) DEFAULT 'percentage',
    commission_value REAL DEFAULT 0,
    active INTEGER DEFAULT 1,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`,
  // companies
  `CREATE TABLE IF NOT EXISTS companies (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    razao_social TEXT NOT NULL,
    nome_fantasia TEXT,
    cnpj_cpf TEXT UNIQUE NOT NULL,
    telefone TEXT,
    email TEXT,
    cep TEXT,
    logradouro TEXT,
    numero TEXT,
    complemento TEXT,
    bairro TEXT,
    cidade TEXT,
    estado TEXT,
    status TEXT CHECK(status IN ('active', 'blocked', 'expired')) DEFAULT 'active',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`,
  // clients
  `CREATE TABLE IF NOT EXISTS clients (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    company_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    phone TEXT,
    email TEXT,
    address TEXT,
    gender TEXT,
    birth_date TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
  )`,
  // services
  `CREATE TABLE IF NOT EXISTS services (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    company_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    description TEXT,
    price REAL NOT NULL,
    duration INTEGER DEFAULT 30,
    active INTEGER DEFAULT 1,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
  )`,
  // products
  `CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    company_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    description TEXT,
    price REAL,
    stock_quantity INTEGER DEFAULT 0,
    min_stock INTEGER DEFAULT 0,
    unit TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
  )`,
  // stock_movements
  `CREATE TABLE IF NOT EXISTS stock_movements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    product_id INTEGER,
    quantity INTEGER NOT NULL,
    type TEXT CHECK(type IN ('in', 'out')),
    reason TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (product_id) REFERENCES products(id)
  )`,
  // comandas
  `CREATE TABLE IF NOT EXISTS comandas (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    company_id INTEGER NOT NULL,
    client_id INTEGER,
    professional_id INTEGER,
    status TEXT CHECK(status IN ('open', 'in_progress', 'paid', 'pending')) DEFAULT 'open',
    total_amount REAL DEFAULT 0,
    discount_amount REAL DEFAULT 0,
    final_amount REAL DEFAULT 0,
    payment_date DATETIME,
    appointment_date DATETIME,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
    FOREIGN KEY (client_id) REFERENCES clients(id),
    FOREIGN KEY (professional_id) REFERENCES users(id)
  )`,
  // comanda_items
  `CREATE TABLE IF NOT EXISTS comanda_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    comanda_id INTEGER,
    service_id INTEGER,
    quantity INTEGER DEFAULT 1,
    unit_price REAL NOT NULL,
    total_price REAL NOT NULL,
    professional_commission REAL,
    FOREIGN KEY (comanda_id) REFERENCES comandas(id),
    FOREIGN KEY (service_id) REFERENCES services(id)
  )`,
  // payments
  `CREATE TABLE IF NOT EXISTS payments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    comanda_id INTEGER,
    amount REAL NOT NULL,
    payment_method TEXT,
    payment_date DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (comanda_id) REFERENCES comandas(id)
  )`,
  // appointments
  `CREATE TABLE IF NOT EXISTS appointments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    company_id INTEGER NOT NULL,
    client_id INTEGER,
    professional_id INTEGER,
    service_id INTEGER,
    appointment_date DATETIME NOT NULL,
    duration INTEGER DEFAULT 30,
    status TEXT CHECK(status IN ('scheduled', 'completed', 'cancelled')) DEFAULT 'scheduled',
    reminder_sent INTEGER DEFAULT 0,
    whatsapp_message_sent INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
    FOREIGN KEY (client_id) REFERENCES clients(id),
    FOREIGN KEY (professional_id) REFERENCES users(id),
    FOREIGN KEY (service_id) REFERENCES services(id)
  )`,
  // coupons
  `CREATE TABLE IF NOT EXISTS coupons (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    company_id INTEGER NOT NULL,
    code TEXT NOT NULL,
    description TEXT,
    discount_type TEXT CHECK(discount_type IN ('percentage', 'fixed')) DEFAULT 'percentage',
    discount_value REAL NOT NULL,
    valid_until DATETIME,
    client_id INTEGER,
    usage_limit INTEGER DEFAULT 1,
    used_count INTEGER DEFAULT 0,
    active INTEGER DEFAULT 1,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
    FOREIGN KEY (client_id) REFERENCES clients(id)
  )`,
  // config (global)
  `CREATE TABLE IF NOT EXISTS config (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    professional_of_month_enabled INTEGER DEFAULT 1
  )`,
  // company_settings
  `CREATE TABLE IF NOT EXISTS company_settings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    company_id INTEGER UNIQUE NOT NULL,
    nome_fantasia TEXT,
    razao_social TEXT,
    cnpj_cpf TEXT,
    cep TEXT,
    logradouro TEXT,
    numero TEXT,
    complemento TEXT,
    bairro TEXT,
    cidade TEXT,
    estado TEXT,
    logo_url TEXT,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
  )`,
  // company_licenses
  `CREATE TABLE IF NOT EXISTS company_licenses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    company_id INTEGER NOT NULL,
    plan_name TEXT,
    license_days INTEGER DEFAULT 30,
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    amount_paid REAL DEFAULT 0,
    payment_method TEXT,
    payment_date DATETIME,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (company_id) REFERENCES companies(id)
  )`,
  // user_companies
  `CREATE TABLE IF NOT EXISTS user_companies (
    user_id INTEGER NOT NULL,
    company_id INTEGER NOT NULL,
    role TEXT DEFAULT 'user',
    PRIMARY KEY (user_id, company_id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
  )`,
  // NOVAS TABELAS PARA MÓDULO FINANCEIRO
  `CREATE TABLE IF NOT EXISTS financial_categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    company_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    type TEXT CHECK(type IN ('expense', 'income')) NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS financial_accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    company_id INTEGER NOT NULL,
    category_id INTEGER,
    description TEXT NOT NULL,
    amount REAL NOT NULL,
    due_date DATE NOT NULL,
    payment_date DATE,
    status TEXT CHECK(status IN ('pending', 'paid', 'overdue', 'cancelled')) DEFAULT 'pending',
    type TEXT CHECK(type IN ('payable', 'receivable')) NOT NULL,
    payment_method TEXT,
    notes TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
    FOREIGN KEY (category_id) REFERENCES financial_categories(id)
  )`
];

// Índices para performance
const indexes = [
  `CREATE INDEX IF NOT EXISTS idx_financial_company_status ON financial_accounts(company_id, status)`,
  `CREATE INDEX IF NOT EXISTS idx_financial_due_date ON financial_accounts(due_date)`
];

// Executar cada tabela sequencialmente
db.serialize(() => {
  tables.forEach((sql, index) => {
    db.run(sql, (err) => {
      if (err) {
        console.error(`❌ Erro ao criar tabela #${index}:`, err.message);
        process.exit(1);
      }
    });
  });

  indexes.forEach(sql => db.run(sql));

  // Adicionar coluna payment_method se não existir (para quem já tinha o banco)
  db.run(`ALTER TABLE financial_accounts ADD COLUMN payment_method TEXT`, (err) => {
    if (err && !err.message.includes('duplicate column')) {
      console.warn('⚠️ Aviso ao adicionar coluna payment_method:', err.message);
    }
  });

  // Inserções iniciais
  db.run(`INSERT OR IGNORE INTO config (id, professional_of_month_enabled) VALUES (1, 1)`);
  db.run(`INSERT OR IGNORE INTO companies (id, razao_social, nome_fantasia, cnpj_cpf, status) VALUES (1, 'Barbearia SEICTECH', 'SEICTECH', '00.000.000/0001-00', 'active')`);
  db.run(`INSERT OR IGNORE INTO company_settings (company_id, nome_fantasia, razao_social, cnpj_cpf) VALUES (1, 'SEICTECH', 'Barbearia SEICTECH', '00.000.000/0001-00')`);
  db.run(`INSERT OR IGNORE INTO services (company_id, name, price, duration) VALUES 
    (1, 'Corte de Cabelo', 35.00, 30),
    (1, 'Barba', 25.00, 20),
    (1, 'Corte + Barba', 55.00, 50),
    (1, 'Pezinho', 15.00, 15),
    (1, 'Sobrancelha', 10.00, 10)`);

  // Garantir coluna appointment_date (ignorar se já existir)
  db.run(`ALTER TABLE comandas ADD COLUMN appointment_date DATETIME`, (err) => {
    if (err && !err.message.includes('duplicate column')) {
      console.warn('⚠️ Aviso ao adicionar coluna appointment_date:', err.message);
    }
  });
});

// Criar/atualizar super admin após as tabelas estarem prontas
db.serialize(async () => {
  const email = 'sichoski.analista@gmail.com';
  const plainPassword = 'Bolsonaro@2022';
  try {
    const hashedPassword = await bcrypt.hash(plainPassword, 10);
    db.get(`SELECT id FROM users WHERE email = ?`, [email], (err, row) => {
      if (err) {
        console.error('Erro ao verificar super admin:', err);
        return;
      }
      if (row) {
        db.run(`UPDATE users SET password = ?, type = 'super_admin' WHERE email = ?`, [hashedPassword, email], (err) => {
          if (err) console.error('Erro ao atualizar super admin:', err);
          else console.log(`🔐 Super Admin atualizado: ${email} / ${plainPassword}`);
        });
      } else {
        db.run(`INSERT INTO users (name, email, password, type, active) VALUES (?, ?, ?, ?, ?)`,
          ['Super Admin', email, hashedPassword, 'super_admin', 1], function(err) {
            if (err) console.error('Erro ao criar super admin:', err);
            else console.log(`🔐 Super Admin criado: ${email} / ${plainPassword} (ID: ${this.lastID})`);
          });
      }
    });
  } catch (hashErr) {
    console.error('Erro ao gerar hash da senha:', hashErr);
  }

  // Associar super admin à empresa padrão
  db.get(`SELECT id FROM users WHERE email = ?`, [email], (err, user) => {
    if (err || !user) return;
    db.run(`INSERT OR IGNORE INTO user_companies (user_id, company_id, role) VALUES (?, ?, ?)`, [user.id, 1, 'admin']);
  });

  // Categorias financeiras padrão (opcional)
  db.run(`INSERT OR IGNORE INTO financial_categories (company_id, name, type) VALUES 
    (1, 'Aluguel', 'expense'),
    (1, 'Produtos', 'expense'),
    (1, 'Salários', 'expense'),
    (1, 'Vendas', 'income')`);
});

console.log('✅ Banco de dados inicializado com sucesso.');

module.exports = db;