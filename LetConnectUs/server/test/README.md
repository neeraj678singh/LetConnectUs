# Server tests

They need a PostgreSQL database that is **not** your real one, with a name that contains `test`.

```bash
createdb connect_us_test
export TEST_DATABASE_URL=postgres://USER:PASSWORD@localhost:5432/connect_us_test
DATABASE_URL=$TEST_DATABASE_URL npm run db:migrate
npm test
```
