# The service can always be rebuilt

The connector connects to the service, not the other way round, with an address and a secret key
from its config. The server doesn't have to open any ports, and they can be on separate machines.

The server's world is the only copy that matters, and everything the service stores came from it. If
the service is down, the connector remembers which chunks have changed, across restarts too, and
sends them once it's back. If the service loses everything, an import (see ADR 0012) puts it all
back, so it never needs backing up, and changing how it stores things can just mean importing again.
