package visitor

import (
	"testing"

	"github.com/shoenig/test/must"
)

func TestDimensionName(t *testing.T) {
	listed := map[string]string{"minecraft:the_nether": "Hell"}
	sent := map[string]string{"minecraft:the_nether": "Nether", "aether:the_aether": "Aether"}

	must.Eq(t, "Hell", dimensionName("minecraft:the_nether", listed, sent))
	must.Eq(t, "Aether", dimensionName("aether:the_aether", listed, sent))
	must.Eq(t, "The End", dimensionName("minecraft:the_end", listed, sent))
	must.Eq(t, "Deep Dark Depths", dimensionName("mod:caves/deep_dark-depths", listed, sent))
	must.Eq(t, "mod:__", dimensionName("mod:__", listed, sent))
}
