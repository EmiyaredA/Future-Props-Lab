"""Preserve the current desktop Visual storage in the compatibility website."""
# ruff: noqa: E501 -- exact registered source SQL

MIGRATION_ID = "0140_visual_return_storage"
SQL = """
UPDATE visual_scripts
SET episodes = (
  SELECT json_group_array(json_set(json(e.value), '$.scenes', json_array(json_object(
    'id', lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) ||
          '-4' || substr(lower(hex(randomblob(2))), 2) ||
          '-8' || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6))),
    'title', '待整理场景',
    'shots', json_extract(e.value, '$.scenes')
  ))))
  FROM json_each(visual_scripts.episodes) AS e
);


CREATE TABLE visual_project_settings (
    id VARCHAR(36) PRIMARY KEY NOT NULL,
    project_id VARCHAR(36) NOT NULL REFERENCES visual_workshop_projects(id) ON DELETE CASCADE,
    kind VARCHAR(16) NOT NULL,
    title VARCHAR(120) NOT NULL,
    design TEXT NOT NULL DEFAULT '',
    card_id VARCHAR(36),
    revision INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX ix_visual_project_settings_project_id ON visual_project_settings(project_id);
CREATE INDEX ix_visual_project_settings_card_id ON visual_project_settings(card_id);


CREATE TABLE visual_project_copies (
    owner_user_id VARCHAR(36) NOT NULL,
    request_id VARCHAR(36) NOT NULL,
    source_project_id VARCHAR(36) NOT NULL,
    batch_id VARCHAR(32) NOT NULL,
    PRIMARY KEY (owner_user_id, request_id)
);


ALTER TABLE visual_project_copies ADD COLUMN copy_scope VARCHAR(24) NOT NULL DEFAULT 'full';


ALTER TABLE visual_generation_tasks ADD COLUMN input_revision JSON;
ALTER TABLE visual_node_outputs ADD COLUMN input_revision JSON;


CREATE TABLE visual_card_cleanups (
 owner_user_id VARCHAR(36) NOT NULL, request_id VARCHAR(36) NOT NULL,
 fingerprint VARCHAR(64) NOT NULL, deleted_card_ids JSON NOT NULL, changed_cards JSON NOT NULL,
 PRIMARY KEY(owner_user_id, request_id)
);
CREATE TABLE visual_card_cleanup_files (
 owner_user_id VARCHAR(36) NOT NULL, request_id VARCHAR(36) NOT NULL,
 asset_id VARCHAR(36) NOT NULL, revision INTEGER NOT NULL, status VARCHAR(16) NOT NULL, data JSON NOT NULL,
 PRIMARY KEY(owner_user_id, request_id, asset_id)
);
CREATE INDEX ix_card_cleanup_reserved ON visual_card_cleanup_files(asset_id, status);

CREATE TRIGGER visual_asset_cards_cleanup_insert BEFORE INSERT ON visual_asset_cards
WHEN EXISTS (SELECT 1 FROM visual_card_cleanup_files WHERE status IN ('pending', 'deleted') AND (instr(COALESCE(NEW.data, ''), asset_id) > 0 OR instr(COALESCE(NEW.media_projects, ''), asset_id) > 0))
BEGIN SELECT RAISE(ABORT, 'visual_card_media_cleanup'); END;

CREATE TRIGGER visual_asset_cards_cleanup_update BEFORE UPDATE ON visual_asset_cards
WHEN EXISTS (SELECT 1 FROM visual_card_cleanup_files WHERE status IN ('pending', 'deleted') AND (instr(COALESCE(NEW.data, ''), asset_id) > 0 OR instr(COALESCE(NEW.media_projects, ''), asset_id) > 0))
BEGIN SELECT RAISE(ABORT, 'visual_card_media_cleanup'); END;

CREATE TRIGGER visual_canvas_documents_cleanup_insert BEFORE INSERT ON visual_canvas_documents
WHEN EXISTS (SELECT 1 FROM visual_card_cleanup_files WHERE status IN ('pending', 'deleted') AND (instr(COALESCE(NEW.nodes, ''), asset_id) > 0))
BEGIN SELECT RAISE(ABORT, 'visual_card_media_cleanup'); END;

CREATE TRIGGER visual_canvas_documents_cleanup_update BEFORE UPDATE ON visual_canvas_documents
WHEN EXISTS (SELECT 1 FROM visual_card_cleanup_files WHERE status IN ('pending', 'deleted') AND (instr(COALESCE(NEW.nodes, ''), asset_id) > 0))
BEGIN SELECT RAISE(ABORT, 'visual_card_media_cleanup'); END;

CREATE TRIGGER visual_previs_scenes_cleanup_insert BEFORE INSERT ON visual_previs_scenes
WHEN EXISTS (SELECT 1 FROM visual_card_cleanup_files WHERE status IN ('pending', 'deleted') AND (instr(COALESCE(NEW.document, ''), asset_id) > 0))
BEGIN SELECT RAISE(ABORT, 'visual_card_media_cleanup'); END;

CREATE TRIGGER visual_previs_scenes_cleanup_update BEFORE UPDATE ON visual_previs_scenes
WHEN EXISTS (SELECT 1 FROM visual_card_cleanup_files WHERE status IN ('pending', 'deleted') AND (instr(COALESCE(NEW.document, ''), asset_id) > 0))
BEGIN SELECT RAISE(ABORT, 'visual_card_media_cleanup'); END;

CREATE TRIGGER visual_scripts_cleanup_insert BEFORE INSERT ON visual_scripts
WHEN EXISTS (SELECT 1 FROM visual_card_cleanup_files WHERE status IN ('pending', 'deleted') AND (instr(COALESCE(NEW.episodes, ''), asset_id) > 0))
BEGIN SELECT RAISE(ABORT, 'visual_card_media_cleanup'); END;

CREATE TRIGGER visual_scripts_cleanup_update BEFORE UPDATE ON visual_scripts
WHEN EXISTS (SELECT 1 FROM visual_card_cleanup_files WHERE status IN ('pending', 'deleted') AND (instr(COALESCE(NEW.episodes, ''), asset_id) > 0))
BEGIN SELECT RAISE(ABORT, 'visual_card_media_cleanup'); END;

CREATE TRIGGER visual_storyboards_cleanup_insert BEFORE INSERT ON visual_storyboards
WHEN EXISTS (SELECT 1 FROM visual_card_cleanup_files WHERE status IN ('pending', 'deleted') AND (instr(COALESCE(NEW.shots, ''), asset_id) > 0))
BEGIN SELECT RAISE(ABORT, 'visual_card_media_cleanup'); END;

CREATE TRIGGER visual_storyboards_cleanup_update BEFORE UPDATE ON visual_storyboards
WHEN EXISTS (SELECT 1 FROM visual_card_cleanup_files WHERE status IN ('pending', 'deleted') AND (instr(COALESCE(NEW.shots, ''), asset_id) > 0))
BEGIN SELECT RAISE(ABORT, 'visual_card_media_cleanup'); END;

CREATE TRIGGER visual_creation_links_cleanup_insert BEFORE INSERT ON visual_creation_links
WHEN EXISTS (SELECT 1 FROM visual_card_cleanup_files WHERE status IN ('pending', 'deleted') AND (instr(COALESCE(NEW.scenes, ''), asset_id) > 0 OR instr(COALESCE(NEW.objects, ''), asset_id) > 0))
BEGIN SELECT RAISE(ABORT, 'visual_card_media_cleanup'); END;

CREATE TRIGGER visual_creation_links_cleanup_update BEFORE UPDATE ON visual_creation_links
WHEN EXISTS (SELECT 1 FROM visual_card_cleanup_files WHERE status IN ('pending', 'deleted') AND (instr(COALESCE(NEW.scenes, ''), asset_id) > 0 OR instr(COALESCE(NEW.objects, ''), asset_id) > 0))
BEGIN SELECT RAISE(ABORT, 'visual_card_media_cleanup'); END;

CREATE TRIGGER visual_generation_tasks_cleanup_insert BEFORE INSERT ON visual_generation_tasks
WHEN EXISTS (SELECT 1 FROM visual_card_cleanup_files WHERE status IN ('pending', 'deleted') AND (instr(COALESCE(NEW.request_payload, ''), asset_id) > 0 OR instr(COALESCE(NEW.input_revision, ''), asset_id) > 0 OR instr(COALESCE(NEW.result_asset_id, ''), asset_id) > 0))
BEGIN SELECT RAISE(ABORT, 'visual_card_media_cleanup'); END;

CREATE TRIGGER visual_generation_tasks_cleanup_update BEFORE UPDATE ON visual_generation_tasks
WHEN EXISTS (SELECT 1 FROM visual_card_cleanup_files WHERE status IN ('pending', 'deleted') AND (instr(COALESCE(NEW.request_payload, ''), asset_id) > 0 OR instr(COALESCE(NEW.input_revision, ''), asset_id) > 0 OR instr(COALESCE(NEW.result_asset_id, ''), asset_id) > 0))
BEGIN SELECT RAISE(ABORT, 'visual_card_media_cleanup'); END;

CREATE TRIGGER visual_generation_batches_cleanup_insert BEFORE INSERT ON visual_generation_batches
WHEN EXISTS (SELECT 1 FROM visual_card_cleanup_files WHERE status IN ('pending', 'deleted') AND (instr(COALESCE(NEW.source_items, ''), asset_id) > 0 OR instr(COALESCE(NEW.result_asset_id, ''), asset_id) > 0))
BEGIN SELECT RAISE(ABORT, 'visual_card_media_cleanup'); END;

CREATE TRIGGER visual_generation_batches_cleanup_update BEFORE UPDATE ON visual_generation_batches
WHEN EXISTS (SELECT 1 FROM visual_card_cleanup_files WHERE status IN ('pending', 'deleted') AND (instr(COALESCE(NEW.source_items, ''), asset_id) > 0 OR instr(COALESCE(NEW.result_asset_id, ''), asset_id) > 0))
BEGIN SELECT RAISE(ABORT, 'visual_card_media_cleanup'); END;

CREATE TRIGGER visual_node_outputs_cleanup_insert BEFORE INSERT ON visual_node_outputs
WHEN EXISTS (SELECT 1 FROM visual_card_cleanup_files WHERE status IN ('pending', 'deleted') AND (instr(COALESCE(NEW.asset_id, ''), asset_id) > 0 OR instr(COALESCE(NEW.inspection_asset_id, ''), asset_id) > 0 OR instr(COALESCE(NEW.input_snapshot, ''), asset_id) > 0 OR instr(COALESCE(NEW.input_revision, ''), asset_id) > 0))
BEGIN SELECT RAISE(ABORT, 'visual_card_media_cleanup'); END;

CREATE TRIGGER visual_node_outputs_cleanup_update BEFORE UPDATE ON visual_node_outputs
WHEN EXISTS (SELECT 1 FROM visual_card_cleanup_files WHERE status IN ('pending', 'deleted') AND (instr(COALESCE(NEW.asset_id, ''), asset_id) > 0 OR instr(COALESCE(NEW.inspection_asset_id, ''), asset_id) > 0 OR instr(COALESCE(NEW.input_snapshot, ''), asset_id) > 0 OR instr(COALESCE(NEW.input_revision, ''), asset_id) > 0))
BEGIN SELECT RAISE(ABORT, 'visual_card_media_cleanup'); END;


ALTER TABLE visual_card_cleanups ADD COLUMN detached_documents JSON NOT NULL DEFAULT '[]';
ALTER TABLE visual_card_cleanups ADD COLUMN reference_request_ids JSON NOT NULL DEFAULT '[]';
"""
