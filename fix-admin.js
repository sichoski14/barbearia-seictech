const sqlite3 = require('sqlite3').verbose();
const bcrypt = require('bcrypt');
const path = require('path');

const db = new sqlite3.Database(path.join(__dirname, 'barbearia.db'));

const email = 'sichoski.analista@gmail.com';
const senhaCorreta = 'Bolsonaro@2022';

console.log('🔧 Corrigindo super admin...');
console.log(`   Email: ${email}`);
console.log(`   Senha: ${senhaCorreta}`);

bcrypt.hash(senhaCorreta, 10).then(hashedPassword => {
  db.get(`SELECT id FROM users WHERE email = ?`, [email], (err, row) => {
    if (err) {
      console.error('❌ Erro ao consultar usuário:', err.message);
      db.close();
      return;
    }

    if (row) {
      db.run(
        `UPDATE users SET password = ?, type = 'admin', active = 1 WHERE email = ?`,
        [hashedPassword, email],
        function(err) {
          if (err) {
            console.error('❌ Erro ao atualizar senha:', err.message);
          } else {
            console.log('✅ Senha do super admin ATUALIZADA com sucesso!');
            console.log('   Agora você pode fazer login com as credenciais acima.');
          }
          db.close();
        }
      );
    } else {
      db.run(
        `INSERT INTO users (name, email, password, type, active, commission_value) VALUES (?, ?, ?, ?, ?, ?)`,
        ['Super Admin', email, hashedPassword, 'admin', 1, 0],
        function(err) {
          if (err) {
            console.error('❌ Erro ao criar super admin:', err.message);
          } else {
            console.log('✅ Super admin CRIADO com sucesso!');
            console.log(`   ID: ${this.lastID}`);
          }
          db.close();
        }
      );
    }
  });
}).catch(err => {
  console.error('❌ Erro ao gerar hash da senha:', err);
  db.close();
});