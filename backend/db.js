const mysql = require('mysql2/promise');
const fs = require('node:fs/promises');
const path = require('node:path');

const config = {
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'jen_tech',
};

const pool = mysql.createPool({
  ...config,
  waitForConnections: true,
  connectionLimit: 10,
  decimalNumbers: true
});

async function initializeDatabase() {
  const bootstrap = await mysql.createConnection({
    host: config.host,
    port: config.port,
    user: config.user,
    password: config.password,
  });

  try {
    const database = `\`${config.database.replace(/`/g, '``')}\``;
    await bootstrap.query(`CREATE DATABASE IF NOT EXISTS ${database} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  } finally {
    await bootstrap.end();
  }

  const schema = await fs.readFile(path.join(__dirname, 'schema.sql'), 'utf8');
  const statements = schema
    .split(';')
    .map(statement => statement.trim())
    .filter(statement => statement && !/^CREATE DATABASE\b/i.test(statement) && !/^USE\b/i.test(statement));

  for (const statement of statements) {
    await pool.query(statement);
  }
}

module.exports = { pool, initializeDatabase };
