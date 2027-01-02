-- What a card lists of the plugin's own, that is no task (docs/design/plugins/runtime.md#卡片的清单).
ALTER TABLE plugin_cards ADD COLUMN rows TEXT CHECK (rows IS NULL OR json_valid(rows));
