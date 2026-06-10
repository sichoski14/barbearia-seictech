const sqlite3 = require('sqlite3').verbose();
const bcrypt = require('bcrypt');

const db = new sqlite3.Database('./database/barbearia.db');

async function criarAdmin() {
  const email = 'admin@seictech.com';
  const password = 'admin123';
  const hashedPassword = await bcrypt.hash(password, 10);
  
  // Verifica se já existe
  db.get(`SELECT id FROM users WHERE email = ?`, [email], async (err, row) => {
    if (row) {
      // Atualiza a senha
      db.run(`UPDATE users SET password = ? WHERE email = ?`, [hashedPassword, email], (err) => {
        if (err) console.error('Erro ao atualizar:', err);
        else console.log('✅ Senha do admin atualizada com sucesso!');
        db.close();
      });
    } else {
      // Insere novo admin
      db.run(`INSERT INTO users (name, email, password, type) VALUES (?, ?, ?, ?)`,
        ['Administrador', email, hashedPassword, 'admin'], function(err) {
          if (err) console.error('Erro ao inserir:', err);
          else console.log('✅ Admin criado com sucesso! ID:', this.lastID);
          db.close();
        });
    }
  });
}

criarAdmin();