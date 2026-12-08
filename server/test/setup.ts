process.env.DATABASE_URL ??= 'postgres://organizador:dev@localhost:5432/organizador_test';
process.env.TEST_DATABASE_URL ??= process.env.DATABASE_URL;
process.env.APP_ORIGIN ??= 'http://localhost:5173';
