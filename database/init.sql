-- Tabela de usuários (profissionais e administradores)
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  password TEXT NOT NULL,
  type TEXT CHECK(type IN ('admin', 'professional')) DEFAULT 'professional',
  commission_type TEXT CHECK(commission_type IN ('percentage', 'fixed')) DEFAULT 'percentage',
  commission_value REAL DEFAULT 0,
  active INTEGER DEFAULT 1,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- Tabela de clientes
CREATE TABLE IF NOT EXISTS clients (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  phone TEXT,
  email TEXT,
  address TEXT,
  gender TEXT,
  birth_date TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- Tabela de serviços
CREATE TABLE IF NOT EXISTS services (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  description TEXT,
  price REAL NOT NULL,
  duration INTEGER DEFAULT 30,
  active INTEGER DEFAULT 1,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- Tabela de produtos/estoque
CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  description TEXT,
  price REAL,
  stock_quantity INTEGER DEFAULT 0,
  min_stock INTEGER DEFAULT 0,
  unit TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- Movimentações de estoque
CREATE TABLE IF NOT EXISTS stock_movements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER,
  quantity INTEGER NOT NULL,
  type TEXT CHECK(type IN ('in', 'out')),
  reason TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (product_id) REFERENCES products(id)
);

-- Comandas (ordens de serviço)
CREATE TABLE IF NOT EXISTS comandas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id INTEGER,
  professional_id INTEGER,
  status TEXT CHECK(status IN ('pending', 'in_progress', 'completed', 'paid')) DEFAULT 'pending',
  total_amount REAL DEFAULT 0,
  discount_amount REAL DEFAULT 0,
  final_amount REAL DEFAULT 0,
  payment_date DATETIME,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (client_id) REFERENCES clients(id),
  FOREIGN KEY (professional_id) REFERENCES users(id)
);

-- Itens da comanda
CREATE TABLE IF NOT EXISTS comanda_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  comanda_id INTEGER,
  service_id INTEGER,
  quantity INTEGER DEFAULT 1,
  unit_price REAL NOT NULL,
  total_price REAL NOT NULL,
  professional_commission REAL,
  FOREIGN KEY (comanda_id) REFERENCES comandas(id),
  FOREIGN KEY (service_id) REFERENCES services(id)
);

-- Pagamentos (para importação)
CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  comanda_id INTEGER,
  amount REAL NOT NULL,
  payment_method TEXT,
  payment_date DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (comanda_id) REFERENCES comandas(id)
);

-- Agendamentos
CREATE TABLE IF NOT EXISTS appointments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id INTEGER,
  professional_id INTEGER,
  service_id INTEGER,
  appointment_date DATETIME NOT NULL,
  duration INTEGER DEFAULT 30,
  status TEXT CHECK(status IN ('scheduled', 'completed', 'cancelled')) DEFAULT 'scheduled',
  reminder_sent INTEGER DEFAULT 0,
  whatsapp_message_sent INTEGER DEFAULT 0,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (client_id) REFERENCES clients(id),
  FOREIGN KEY (professional_id) REFERENCES users(id),
  FOREIGN KEY (service_id) REFERENCES services(id)
);

-- Cupons de desconto
CREATE TABLE IF NOT EXISTS coupons (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT UNIQUE NOT NULL,
  description TEXT,
  discount_type TEXT CHECK(discount_type IN ('percentage', 'fixed')) DEFAULT 'percentage',
  discount_value REAL NOT NULL,
  valid_until DATETIME,
  client_id INTEGER,
  usage_limit INTEGER DEFAULT 1,
  used_count INTEGER DEFAULT 0,
  active INTEGER DEFAULT 1,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (client_id) REFERENCES clients(id)
);

-- Histórico de envio de mensagens WhatsApp (log)
CREATE TABLE IF NOT EXISTS whatsapp_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  recipient_number TEXT,
  message TEXT,
  type TEXT,
  status TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- Inserir usuário admin padrão (senha: admin123)
INSERT OR IGNORE INTO users (name, email, password, type) 
VALUES ('Administrador', 'admin@seictech.com', '$2b$10$9ZtYQ6ZtYQ6ZtYQ6ZtYQ6u', 'admin');

-- Inserir serviços padrão
INSERT OR IGNORE INTO services (name, price, duration) VALUES 
('Corte de Cabelo', 35.00, 30),
('Barba', 25.00, 20),
('Corte + Barba', 55.00, 50),
('Pezinho', 15.00, 15),
('Sobrancelha', 10.00, 10);