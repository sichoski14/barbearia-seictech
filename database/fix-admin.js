const sqlite3 = require('sqlite3').verbose();
const bcrypt = require('bcrypt');

const db = new sqlite3.Database('./database/barbearia.db');

async function fixAdmin() {
  const email = 'admin@seictech.com';
  const plainPassword = 'admin123';
  
  // Gera o hash correto da senha
  const hashedPassword = await bcrypt.hash(plainPassword, 10);
  
  // Verifica se a tabela users existe
  db.get(`SELECT name FROM sqlite_master WHERE type='table' AND name='users'`, (err, table) => {
    if (!table) {
      console.log('❌ Tabela users não existe. Execute npm start primeiro para criar o banco.');
      db.close();
      return;
    }
    
    // Verifica se o admin já existe
    db.get(`SELECT id, password FROM users WHERE email = ?`, [email], async (err, user) => {
      if (err) {
        console.error('Erro na consulta:', err);
        db.close();
        return;
      }
      
      if (user) {
        // Atualiza a senha
        db.run(`UPDATE users SET password = ? WHERE email = ?`, [hashedPassword, email], (err) => {
          if (err) {
            console.error('Erro ao atualizar:', err);
          } else {
            console.log('✅ Senha do administrador atualizada com sucesso!');
            console.log(`   Email: ${email}`);
            console.log(`   Senha: ${plainPassword}`);
          }
          db.close();
        });
      } else {
        // Insere novo admin
        db.run(`INSERT INTO users (name, email, password, type, active) VALUES (?, ?, ?, ?, ?)`,
          ['Administrador', email, hashedPassword, 'admin', 1], function(err) {
            if (err) {
              console.error('Erro ao inserir:', err);
            } else {
              console.log('✅ Administrador criado com sucesso!');
              console.log(`   Email: ${email}`);
              console.log(`   Senha: ${plainPassword}`);
              console.log(`   ID: ${this.lastID}`);
            }
            db.close();
          });
      }
    });
  });
}

fixAdmin();