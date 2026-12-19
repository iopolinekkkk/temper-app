-- Только для владельца БД. Замените значение в кавычках на логин.
DO $$
DECLARE
  target_login text := 'ВАШ_ЛОГИН';
  target_id uuid;
BEGIN
  SELECT id INTO STRICT target_id FROM temper.users
    WHERE lower(btrim(login)) = lower(btrim(target_login)) FOR UPDATE;
  UPDATE temper.users SET mentor_id = NULL WHERE mentor_id = target_id;
  UPDATE temper.users SET mentor_id = NULL, cafe_id = NULL, role = 'admin' WHERE id = target_id;
  DELETE FROM temper.sessions WHERE user_id = target_id;
EXCEPTION WHEN NO_DATA_FOUND THEN
  RAISE EXCEPTION 'Пользователь не найден';
END $$;
