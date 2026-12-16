-- Anhänge eingehender Mails (JSON-Liste: id, filename, content_type, size)
ALTER TABLE messages ADD COLUMN attachments TEXT;
