const mysql = require('mysql2/promise');
const fs = require('node:fs/promises');
const path = require('node:path');

const databaseUrl = process.env.MYSQL_URL || process.env.DATABASE_URL;
let urlConfig = {};

if (databaseUrl) {
  const url = new URL(databaseUrl);
  urlConfig = {
    host: url.hostname,
    port: Number(url.port || 3306),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: decodeURIComponent(url.pathname.replace(/^\//, '')),
  };
}

const sslEnabled = process.env.DB_SSL === 'true';
const ssl = sslEnabled ? { rejectUnauthorized: process.env.DB_SSL_REJECT_UNAUTHORIZED !== 'false' } : undefined;

const config = {
  host: urlConfig.host || process.env.DB_HOST || 'localhost',
  port: urlConfig.port || Number(process.env.DB_PORT || 3306),
  user: urlConfig.user || process.env.DB_USER || 'root',
  password: urlConfig.password || process.env.DB_PASSWORD || '',
  database: urlConfig.database || process.env.DB_NAME || 'nova_tech',
};

const pool = mysql.createPool({
  ...config,
  ...(ssl ? { ssl } : {}),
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
    ...(ssl ? { ssl } : {}),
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
