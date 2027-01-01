// Local mode's server and the rules every phone shares, `crates/ios` (docs/ios.md#本机模式), for the app and its widgets. Those returning a string answer with JSON,
// handed back to `nexttodo_free`.

#include <stdbool.h>
#include <stdint.h>

char *nexttodo_start(const char *dir, uint16_t port, const char *log);
void nexttodo_stop(void);
char *nexttodo_session(void);
void nexttodo_pull(uint64_t wait_ms);
bool nexttodo_syncing(void);
bool nexttodo_answers(void);
char *nexttodo_backup(const char *to);
char *nexttodo_prepare(const char *dir, const char *from);
char *nexttodo_commit(const char *dir);
char *nexttodo_file_name(const char *name);
char *nexttodo_remind(const char *kept, const char *call);
char *nexttodo_says(const char *ask, const char *list, const char *written);
void nexttodo_speak(const char *language);
void nexttodo_free(char *s);
