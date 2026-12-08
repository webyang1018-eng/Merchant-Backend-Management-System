export interface Ctx {
  db: import('../db/index.ts').Db;
  now: () => Date;
}
