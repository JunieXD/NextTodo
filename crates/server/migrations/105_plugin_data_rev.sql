-- What a plugin sets is told apart by the change that set it: a later one says what it changes of it alone
-- (docs/design/plugins/data.md#只传改动).

-- That change's id; NULL where something else wrote the value, and for those from before this.
ALTER TABLE plugin_data ADD COLUMN rev TEXT;
