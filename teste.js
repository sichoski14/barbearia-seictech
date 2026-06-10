const express = require('express');
const app = express();
app.get('/', (req, res) => res.send('Servidor OK'));
app.listen(3000, () => console.log('Teste rodando na porta 3000'));