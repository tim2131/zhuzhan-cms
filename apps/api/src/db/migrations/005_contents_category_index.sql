-- 分類頁的文章數量、依分類篩選：補上索引，資料變多時查詢不會變慢
ALTER TABLE contents ADD KEY idx_category (category_id, deleted_at);
