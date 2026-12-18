package visitor

import (
	"strings"

	"github.com/seeruk/scry/service/internal/maplist"
	"github.com/seeruk/scry/service/internal/world"
)

// gameDimensionNames has the names of the game's own dimensions, by their IDs
var gameDimensionNames = map[string]string{
	"minecraft:overworld":  "Overworld",
	"minecraft:the_nether": "The Nether",
	"minecraft:the_end":    "The End",
}

// listedWorld is a world as visitors see it
type listedWorld struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Archived bool   `json:"archived"`
	// Accent is the colour of selected controls, which is left out for the page's own
	Accent string      `json:"accent,omitempty"`
	Maps   []listedMap `json:"maps"`
	// Dimensions has the name of each dimension that there's a map of, in the order of its first map
	Dimensions []maplist.Dimension `json:"dimensions"`
}

// listedMap is a map as visitors see it
type listedMap struct {
	maplist.Map
	// Accent is the colour of selected controls while it's shown, which is left out for the page's
	// own
	Accent string `json:"accent,omitempty"`
}

// listWorld returns a world as visitors see it: the maps its connector sent, with names and
// accents from the service's config over theirs, and the names of their dimensions
func listWorld(w *world.World) (listedWorld, error) {
	sent, err := w.Maps.List()
	if err != nil {
		return listedWorld{}, err
	}
	sentNames, err := w.Maps.DimensionNames()
	if err != nil {
		return listedWorld{}, err
	}

	listing := w.Listing
	maps := make([]listedMap, 0, len(sent))
	dimensions := []maplist.Dimension{}
	named := map[string]bool{}
	for _, m := range sent {
		maps = append(maps, listMap(m, listing))
		if named[m.Dimension] {
			continue
		}
		name := dimensionName(m.Dimension, listing.DimensionNames, sentNames)
		dimensions = append(dimensions, maplist.Dimension{ID: m.Dimension, Name: name})
		named[m.Dimension] = true
	}
	return listedWorld{
		ID: w.ID, Name: w.Name, Archived: w.Archived, Accent: listing.Accent, Maps: maps, Dimensions: dimensions,
	}, nil
}

// listMap returns a map as visitors see it, with its name and accent from the listing if it has
// them, or else its own name and the world's accent
func listMap(m maplist.Map, listing world.Listing) listedMap {
	listed := listedMap{Map: m, Accent: listing.Accent}
	own := listing.Maps[m.ID]
	if own.Name != "" {
		listed.Name = own.Name
	}
	if own.Accent != "" {
		listed.Accent = own.Accent
	}
	return listed
}

// dimensionName returns a dimension's name from the service's config, or else from its connector's,
// or else the game's own name for it, or else one made from its ID
func dimensionName(id string, listed, sent map[string]string) string {
	if name := listed[id]; name != "" {
		return name
	}
	if name := sent[id]; name != "" {
		return name
	}
	if name := gameDimensionNames[id]; name != "" {
		return name
	}
	return nameFromID(id)
}

// nameFromID returns the last part of an ID's path in title case, e.g. "The Aether" for
// "aether:the_aether", or the whole ID if that has no letters or numbers
func nameFromID(id string) string {
	_, path, _ := strings.Cut(id, ":")
	path = path[strings.LastIndex(path, "/")+1:]
	words := strings.FieldsFunc(path, func(r rune) bool { return r == '_' || r == '-' || r == '.' })
	if len(words) == 0 {
		return id
	}
	for i, word := range words {
		words[i] = strings.ToUpper(word[:1]) + word[1:]
	}
	return strings.Join(words, " ")
}
