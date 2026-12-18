# Settings live with what they're about

What's in a world is configured on its server, in the connector's config, e.g. which maps there are,
and whether players are shown. Which worlds there are, and how each is listed, is configured in the
service's, e.g. a world's name, and whether it's archived. An archived world's server may be long
gone, so the service is the only place left to change anything about it.

Some things can be turned off on both sides, e.g. players and their stats, and later areas. The
connector decides what leaves the server, and each world in the service's config decides which of
that the service uses. Visitors only see something if both allow it, so either can turn it off, and
an owner can still hide something in a world whose server is gone. The service's config only has
what it needs to run, besides its worlds.

Anything that's turned off doesn't exist as far as visitors can tell: it isn't sent to them, and the
page has no button for it. What's left can be shown or hidden on the page, which only changes what
that visitor sees. Settings about their own device are theirs too (e.g. how smooth the map should
be), and they're kept in their browser.

## Considered Options

- **Everything in the connector's config**: there'd be one place to look, next to the rest of the
  server's config, but an archived world has no server left to change.
- **Everything in the service's config**: there'd be one place for every world, but maps would be
  set up away from the server they're of, and the service could turn on something that the server
  never meant to send.
