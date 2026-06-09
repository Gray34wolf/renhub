# RenHub Website

## Run with MySQL account system

1. Install and start MySQL or MariaDB.
2. Create the database and table:

```bash
mysql -u root -p < schema.sql
```

3. Create `.env` from `.env.example` and set your MySQL password:

```bash
copy .env.example .env
```

4. Install dependencies:

```bash
npm.cmd install
```

5. Start the website backend:

```bash
npm.cmd start
```

Open `http://127.0.0.1:5173`.

If port `5173` is already busy, stop the old static preview server or set another `PORT` in `.env`.
