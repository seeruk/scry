# Settings live with the server

Everything an owner can configure about their maps is in the connector's config, e.g. which maps
there are, and whether players are shown. The connector tells the service, which adapts to it, and
the service's own config only has what it needs to run. There's one place to look, next to the rest
of the server's config, and the two can't disagree.

Anything that's turned off there doesn't exist as far as visitors can tell: it isn't sent to them,
and the page has no button for it. What's left can be shown or hidden on the page, which only
changes what that visitor sees. Settings about their own device are theirs too (e.g. how smooth the
map should be), and they're kept in their browser.

## Considered Options

- **Each part having its own settings**: the usual way, but turning something off could mean doing
  it twice, and missing one would show something that was meant to be hidden.
