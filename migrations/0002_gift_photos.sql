CREATE TABLE gift_photos (
  gift_id TEXT NOT NULL,
  photo_key TEXT NOT NULL,
  image BLOB NOT NULL,
  PRIMARY KEY (gift_id, photo_key),
  FOREIGN KEY (gift_id) REFERENCES gifts(id) ON DELETE CASCADE
);
