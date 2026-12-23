INSERT INTO "categories" ("name", "slug", "sort_order")
VALUES
  ('Frontend', 'frontend', 10),
  ('Backend', 'backend', 20),
  ('DevOps', 'devops', 30),
  ('Базы данных', 'bazy-dannykh', 40),
  ('Безопасность', 'bezopasnost', 50),
  ('Мобильная разработка', 'mobilnaya-razrabotka', 60),
  ('Инструменты и окружение', 'instrumenty-i-okruzhenie', 70)
ON CONFLICT ("slug") DO NOTHING;
