import { app } from './app.js';
import { config } from './config.js';
import { pool } from './db.js';

app.listen(config.port, () => {
  console.log(`Eduvora API berjalan di http://localhost:${config.port}`);
});

pool
  .query('SELECT 1')
  .then(() => console.log('Database terhubung.'))
  .catch((err) => console.error('Database GAGAL terhubung:', err.message));