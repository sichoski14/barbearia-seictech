# 🪒 Barbearia SEICTECH - Sistema de Gestão Profissional

![Versão](https://img.shields.io/badge/versão-1.0.0-blue)
![Node](https://img.shields.io/badge/node-%3E%3D18.0.0-green)
![Licença](https://img.shields.io/badge/licença-ISC-yellow)
![Status](https://img.shields.io/badge/status-em%20produção-success)

Sistema web completo para gestão de barbearias, desenvolvido com arquitetura monolítica (backend + frontend integrado) utilizando Node.js, Express e SQLite3.

---

## 📑 Índice

- [Visão Geral](#visão-geral)
- [Funcionalidades](#funcionalidades)
- [Arquitetura do Sistema](#arquitetura-do-sistema)
- [Tecnologias Utilizadas](#tecnologias-utilizadas)
- [Estrutura do Projeto](#estrutura-do-projeto)
- [Modelagem do Banco de Dados](#modelagem-do-banco-de-dados)
- [API Endpoints](#api-endpoints)
- [Níveis de Acesso](#níveis-de-acesso)
- [Instalação e Configuração](#instalação-e-configuração)
- [Deploy em Produção](#deploy-em-produção)
- [Segurança](#segurança)
- [Manutenção e Backup](#manutenção-e-backup)
- [Contribuição](#contribuição)
- [Licença](#licença)

---

## Visão Geral

O **Barbearia SEICTECH** é um sistema de gestão empresarial voltado para barbearias e salões de beleza. Ele oferece controle completo sobre:

- **Operacional:** comandas, agendamentos, clientes
- **Financeiro:** contas a pagar/receber, fluxo de caixa
- **Estoque:** produtos e movimentações
- **Relatórios:** faturamento, ranking de profissionais, comissões
- **Administrativo:** gestão de empresas, licenças e usuários (super admin)

O frontend é uma **Single Page Application (SPA)** embutida no próprio servidor Express, eliminando a necessidade de build separado e facilitando o deploy.

---

## Funcionalidades

### 🎛️ Dashboard
- Indicadores de faturamento, ticket médio e profissional destaque
- Gráficos interativos (pizza e barras) com Chart.js
- Filtro por período customizável

### 🧾 Comandas
- CRUD completo com múltiplos serviços por comanda
- Status: Aguardando → Em Atendimento → Concluído
- Pagamento com seleção de forma: Dinheiro, Pix, Débito, Crédito
- Aplicação de cupons de desconto
- Histórico detalhado por cliente

### 📅 Agenda
- Agendamentos com data/hora, profissional, cliente e serviços
- Envio automático de confirmação via **WhatsApp**
- Filtros por data, profissional, cliente e telefone
- Integração com comandas (agendamento → comanda automaticamente)

### 👥 Clientes
- Cadastro com nome, telefone, email, endereço, sexo e data de nascimento
- Histórico completo de serviços realizados
- Lista de aniversariantes do mês com envio de mensagem
- Filtros por nome e telefone

### 💇 Serviços
- Cadastro de serviços com nome, preço e duração
- Ativação/desativação (soft delete)

### 📦 Produtos e Estoque
- Cadastro de produtos com estoque mínimo
- Movimentações de entrada/saída com motivo
- Controle de quantidade em tempo real

### 💰 Financeiro (Admin)
- **Contas a Pagar:** despesas com vencimento, categoria e forma de pagamento
- **Contas a Receber:** receitas previstas
- **Dashboard Financeiro:** gráficos de receitas vs despesas e distribuição por categoria
- Pagamento/Recebimento com seleção de: **Dinheiro, Pix, Cartão, Boleto**
- Categorias personalizáveis (Despesa/Receita)

### 📊 Relatórios
- Faturamento por período com detalhamento por profissional
- Ticket médio e comissões calculadas automaticamente
- Ranking de profissionais (destaque do mês)
- Vendas por forma de pagamento
- Exportação para **PDF** (jsPDF) e **Excel** (SheetJS)

### 🎫 Cupons de Desconto
- Código, percentual de desconto, validade e limite de uso
- Validação automática no pagamento da comanda

### ⚙️ Configurações
- Dados da empresa (nome fantasia, razão social, CNPJ/CPF, endereço)
- Upload de logo
- Busca de endereço por CEP (API ViaCEP)
- Configuração do destaque "Profissional do Mês"

### 🛡️ Painel Administrativo (Super Admin)
- Gestão de empresas (CRUD)
- Gestão de licenças (planos, vigência, pagamentos)
- Gestão de usuários com vínculo a empresas
- Backup e restore do banco de dados
- Dashboard com estatísticas gerais

### 🎨 Interface
- Design responsivo (mobile-first)
- Menu lateral colapsável com estado persistente
- Overlay para dispositivos móveis
- Modais dinâmicos
- Notificações toast

---

## Arquitetura do Sistema

┌─────────────────────────────────────────────────┐
│ CLIENTE │
│ (Navegador Web) │
│ HTML5 + TailwindCSS + Chart.js + jsPDF │
└────────────────┬────────────────────────────────┘
│ HTTP (API REST)
┌────────────────▼────────────────────────────────┐
│ SERVIDOR │
│ (Node.js + Express) │
│ │
│ ┌──────────────────────────────────────────┐ │
│ │ MIDDLEWARES │ │
│ │ • CORS │ │
│ │ • Autenticação JWT │ │
│ │ • Verificação de Licença │ │
│ │ • Controle de Acesso (RBAC) │ │
│ └──────────────────────────────────────────┘ │
│ │
│ ┌──────────────────────────────────────────┐ │
│ │ ROTAS DA API │ │
│ │ /api/login /api/clients │ │
│ │ /api/comandas /api/services │ │
│ │ /api/financial /api/reports │ │
│ │ /api/admin /api/config │ │
│ └──────────────────────────────────────────┘ │
│ │
│ ┌──────────────────────────────────────────┐ │
│ │ FRONTEND (SPA Embarcada) │ │
│ │ Rota "/" retorna HTML completo │ │
│ └──────────────────────────────────────────┘ │
└────────────────┬────────────────────────────────┘
│ SQL (sqlite3)
┌────────────────▼────────────────────────────────┐
│ BANCO DE DADOS (SQLite) │
│ barbearia.db │
│ │
│ Tabelas: users, companies, clients, │
│ services, products, comandas, │
│ comanda_items, payments, appointments, │
│ coupons, financial_accounts, │
│ financial_categories, config, │
│ company_settings, company_licenses, │
│ user_companies │
└─────────────────────────────────────────────────┘



---

## Tecnologias Utilizadas

| Tecnologia | Versão | Finalidade |
|------------|--------|------------|
| **Node.js** | 18.x / 20.x | Runtime JavaScript |
| **Express** | 4.21.2 | Framework web |
| **SQLite3** | 5.1.7 | Banco de dados relacional |
| **jsonwebtoken** | 9.0.2 | Autenticação JWT |
| **bcrypt** | 5.1.1 | Hash de senhas |
| **multer** | 2.0.2 | Upload de arquivos |
| **axios** | 1.7.9 | Requisições HTTP (ViaCEP) |
| **dotenv** | 16.4.7 | Variáveis de ambiente |
| **TailwindCSS** | CDN | Framework CSS utilitário |
| **Chart.js** | CDN | Gráficos interativos |
| **Font Awesome** | 6.0.0 | Ícones |
| **jsPDF** | 2.5.1 | Geração de PDF |
| **SheetJS** | 0.20.2 | Geração de Excel |

---

## Estrutura do Projeto


barbearia-seictech/
│
├── server.js # Servidor principal (backend + frontend SPA)
├── database.js # Schema e inicialização do banco de dados
├── package.json # Dependências e scripts
├── package-lock.json # Lock de versões
├── .env # Variáveis de ambiente (NÃO versionado)
├── .gitignore # Arquivos ignorados pelo Git
├── README.md # Documentação
├── reset-admin.js # Script para resetar senha do admin
├── test-login.js # Script de teste de autenticação
├── teste.js # Script de teste geral
│
├── uploads/ # Uploads de logos (pasta vazia versionada)
│ └── .gitkeep
│
├── backups/ # Backups do banco (pasta vazia versionada)
│ └── .gitkeep
│
└── node_modules/ # Dependências (NÃO versionado)


---

## Modelagem do Banco de Dados

### Diagrama Entidade-Relacionamento (DER)



users ──────────┐
│ 1:N
├────────── user_companies ──────────┐
│ │ N:1
│ ├────────── companies ────── company_licenses
│ │ │
│ │ ├────── company_settings
│ │ │
│ │ ├────── financial_categories
│ │ │
│ │ ├────── financial_accounts
│ │ │
│ │ ├────── clients
│ │ │
│ │ ├────── services
│ │ │
│ │ ├────── products
│ │ │
│ │ ├────── comandas ──── comanda_items
│ │ │ │
│ │ │ └──── payments
│ │ │
│ │ ├────── appointments
│ │ │
│ │ └────── coupons
│
└────────── (professional_id)


### Principais Tabelas

| Tabela | Descrição | Campos Relevantes |
|--------|-----------|-------------------|
| `users` | Usuários do sistema | id, name, email, password, type (super_admin/admin/professional), commission_value |
| `companies` | Empresas cadastradas | id, razao_social, cnpj_cpf, status (active/blocked/expired) |
| `clients` | Clientes da barbearia | id, company_id, name, phone, email, birth_date, gender |
| `services` | Serviços oferecidos | id, company_id, name, price, duration, active |
| `comandas` | Ordens de serviço | id, company_id, client_id, professional_id, status, total_amount, final_amount, discount_amount |
| `comanda_items` | Itens da comanda | id, comanda_id, service_id, quantity, unit_price, total_price |
| `payments` | Pagamentos recebidos | id, comanda_id, amount, payment_method |
| `appointments` | Agendamentos | id, company_id, client_id, professional_id, service_id, appointment_date, status |
| `coupons` | Cupons de desconto | id, company_id, code, discount_type, discount_value, valid_until, usage_limit, used_count |
| `financial_accounts` | Contas financeiras | id, company_id, category_id, description, amount, due_date, type (payable/receivable), status, payment_method |
| `financial_categories` | Categorias financeiras | id, company_id, name, type (expense/income) |
| `company_licenses` | Licenças de uso | id, company_id, plan_name, license_days, start_date, end_date, amount_paid |

---

## API Endpoints

### Autenticação
POST /api/login # Login (retorna JWT)
POST /api/recover-password # Recuperação de senha

### Configurações

GET /api/config # Obter configurações gerais
POST /api/config # Atualizar configurações
GET /api/company-config # Obter dados da empresa
POST /api/company-config # Atualizar dados da empresa
POST /api/company-config/logo # Upload de logo
GET /api/cep/:cep # Buscar endereço por CEP



### Clientes

GET /api/clients?name=&phone= # Listar clientes (com filtros)
POST /api/clients # Criar cliente
PUT /api/clients/:id # Atualizar cliente
DELETE /api/clients/:id # Excluir cliente



### Serviços
GET /api/services # Listar serviços ativos
POST /api/services # Criar serviço



### Usuários

GET /api/users # Listar usuários da empresa
POST /api/users # Criar usuário

text

### Produtos e Estoque
GET /api/products # Listar produtos
POST /api/products # Criar produto
POST /api/stock-movement # Registrar movimentação

text

### Comandas
GET /api/comandas?status=&start_date=&end_date=&professional_id=&client_id= # Listar comandas
GET /api/comandas/total # Total faturado no período
GET /api/comandas/:id # Detalhes da comanda (com itens)
POST /api/comandas # Criar comanda
PUT /api/comandas/:id # Atualizar comanda
PUT /api/comandas/:id/status # Atualizar status
POST /api/comandas/:id/pay # Registrar pagamento

text

### Agenda
GET /api/appointments?start_date=&end_date=&professional_id=&client_id=&phone=&status= # Listar agendamentos
POST /api/appointments # Criar agendamento
PUT /api/appointments/:id # Atualizar agendamento

text

### Cupons
GET /api/coupons # Listar cupons
POST /api/coupons # Criar cupom
PUT /api/coupons/:id # Atualizar cupom
POST /api/coupons/validate # Validar cupom

text

### Relatórios
GET /api/reports/financial?start_date=&end_date= # Relatório financeiro
GET /api/reports/ranking?start_date=&end_date= # Ranking de profissionais
GET /api/reports/payment-methods # Vendas por forma de pagamento
GET /api/reports/professional?start_date=&end_date= # Relatório detalhado por profissional

text

### Financeiro (Admin)
GET /api/financial/categories # Listar categorias
POST /api/financial/categories # Criar categoria
PUT /api/financial/categories/:id # Atualizar categoria
DELETE /api/financial/categories/:id # Excluir categoria
GET /api/financial/accounts?type=&status=&start_date=&end_date=&category_id= # Listar contas
POST /api/financial/accounts # Criar conta
PUT /api/financial/accounts/:id # Atualizar conta
DELETE /api/financial/accounts/:id # Excluir conta
PUT /api/financial/accounts/:id/toggle-status # Pagar/Receber conta
GET /api/financial/summary?start_date=&end_date= # Dashboard financeiro
GET /api/financial/monthly-comparison?year= # Comparativo mensal

text

### Painel Admin (Super Admin)
GET /api/admin/companies # Listar empresas
POST /api/admin/companies # Criar empresa
PUT /api/admin/companies/:id # Atualizar empresa
DELETE /api/admin/companies/:id # Excluir empresa
GET /api/admin/licenses/:companyId # Licenças da empresa
POST /api/admin/licenses # Criar licença
GET /api/admin/users # Listar todos os usuários
POST /api/admin/users # Criar usuário
PUT /api/admin/users/:id # Atualizar usuário
DELETE /api/admin/users/:id # Excluir usuário
GET /api/admin/stats # Estatísticas gerais
GET /api/admin/backup/:companyId # Download backup
POST /api/admin/restore # Restaurar backup

text

---

## Níveis de Acesso (RBAC)

O sistema implementa controle de acesso baseado em funções (Role-Based Access Control):

| Tipo | Descrição | Permissões |
|------|-----------|------------|
| `professional` | Profissional/Barbeiro | Dashboard, Comandas, Agenda, Clientes (leitura) |
| `admin` | Administrador da empresa | Tudo do profissional + Usuários, Serviços, Produtos, Relatórios, Cupons, Configurações, **Financeiro** |
| `super_admin` | Super Administrador | Tudo do admin + **Painel Administrativo** (gestão de empresas, licenças, backup) |

**Middlewares:**
- `authenticateToken`: verifica JWT
- `checkLicense`: verifica se a empresa tem licença ativa
- `adminOnly`: restringe a admins e super admins
- `superAdminOnly`: restringe apenas ao super admin

---

## Instalação e Configuração

### Pré-requisitos
- Node.js 18.x ou 20.x
- npm 9.x ou superior
- Git

### Passo a passo

```bash
# 1. Clone o repositório
git clone https://github.com/sichoski14/barbearia-seictech.git
cd barbearia-seictech

# 2. Instale as dependências
npm install

# 3. Configure as variáveis de ambiente
cp .env.example .env
# Edite o arquivo .env com suas configurações:
#   PORT=3000
#   JWT_SECRET=uma_chave_secreta_muito_forte

# 4. Inicialize o banco de dados
node database.js

# 5. Inicie o servidor
npm start
Acesso inicial
Após a instalação, um Super Admin é criado automaticamente:

Email: sichoski.analista@gmail.com

Senha: Bolsonaro@2022

⚠️ Altere a senha imediatamente após o primeiro login em produção!


