package visitor

import (
	"encoding/json"
	"net/http"

	"github.com/seeruk/scry/service/internal/layer"
	"github.com/seeruk/scry/service/internal/world"
)

// serveLayers sends a world's layers, with the names and colours that its listing gives them, which
// are none if the world's layers aren't shown.
func serveLayers(w http.ResponseWriter, r *http.Request, shown *world.World) {
	listed, err := listLayers(shown)
	if err != nil {
		replyWithError(w, r, err)
		return
	}
	// They change whenever a mod changes them
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Content-Type", "application/json")
	// Encoding plain fields can't fail, and a failed write can't be replied to
	_ = json.NewEncoder(w).Encode(struct {
		Layers []layer.Layer `json:"layers"`
	}{listed})
}

// listLayers returns a world's layers, with the names and colours that its listing gives them
func listLayers(shown *world.World) ([]layer.Layer, error) {
	if !shown.ShowsLayers {
		return []layer.Layer{}, nil
	}
	layers, err := shown.Layers.Layers()
	if err != nil {
		return nil, err
	}
	listed := make([]layer.Layer, 0, len(layers))
	for _, each := range layers {
		listing := shown.Listing.Layers[each.ID]
		if listing.Name != "" {
			each.Name = listing.Name
		}
		if listing.Colour != "" {
			each.Colour = listing.Colour
		}
		listed = append(listed, each)
	}
	return listed, nil
}
