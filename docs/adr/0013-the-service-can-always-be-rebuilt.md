# The service can always be rebuilt

The connector connects to the service, not the other way round, with an address and a secret key
from its config. The server doesn't have to open any ports, and they can be on separate machines.

A world's save is the copy that matters, and everything the service stores for it came from it. If
the service is down, the connector remembers which chunks have changed, across restarts too, and
sends them once it's back. If the service loses a world, an import (see ADR 0012) puts it all back
from the save, and changing how it stores things can just mean importing again.

An archived world can only be imported again by running its save on a server, with a version of the
game that Scry supports. So for an archived world, what the service stores is worth backing up too,
as it's the only copy that can be seen without one. Owners should keep both: the save, to rebuild it
from, and a backup of the service's storage folder.

## Consequences

- After the first release, the service has to upgrade what it's stored when a format changes, as
  an archived world can't always be imported again (see ADR 0005).
