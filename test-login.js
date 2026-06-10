const sqlite3 = require('sqlite3').verbose();
const bcrypt = require('bcrypt');
const path = require('path');

const db = new sqlite3.Database(path.join(__dirname, 'barbearia.db'));

const email = 'sichoski.analista@gmail.com';
const senha = 'Bolsonaro@2022';

db.get(`SELECT * FROM users WHERE email = ?`, [email], async (err, user) => {
  if (err) {
    console.error('Erro na consulta:', err);
    db.close();
    return;
  }
  if (!user) {
    console.log('❌ Usuário não encontrado no banco de dados.');
    db.close();
    return;
  }
  console.log('✅ Usuário encontrado:', user.name);
  console.log('   Email:', user.email);
  console.log('   Tipo:', user.type);
  console.log('   Hash da senha:', user.password.substring(0, 20) + '...');
  
  const match = await bcrypt.compare(senha, user.password);
  if (match) {
    console.log('✅ Senha CORRETA! O login deveria funcionar.');
  } else {
    console.log('❌ Senha INCORRETA! O hash não corresponde.');
  }
  db.close();
});