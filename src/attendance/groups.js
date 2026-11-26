'use strict';

// The two places a name can appear in Zoom's participants panel. Both the
// scraper that reads them and the session that counts them need the same
// vocabulary, so it is defined once here rather than in either of them.

module.exports = {
  IN_MEETING: 'In the meeting',
  WAITING_ROOM: 'Waiting Room',
};
