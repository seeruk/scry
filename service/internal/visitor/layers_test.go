package visitor

import (
	"net/http"
	"testing"

	"github.com/seeruk/scry/service/internal/world"
	"github.com/shoenig/test/must"
)

// zones is layers as the connector sends them
const zones = `{"format":1,"layers":[` +
	`{"id":"mod:zones","name":"Zones","colour":"#e8801a","areas":[]},` +
	`{"id":"mod:claims","name":"Claims","areas":[` +
	`{"dimension":"minecraft:overworld","name":"Home","rectangles":[[0,0,15,15]]}]}]}`

func TestHandler_layers(t *testing.T) {
	t.Run("should list the layers as the connector sent them", func(t *testing.T) {
		handler, one, _ := newHandler(t)
		must.NoError(t, one.Layers.Replace([]byte(zones)))

		reply := get(handler, "/worlds/one/layers", "")

		must.Eq(t, http.StatusOK, reply.Code)
		must.Eq(t, "no-cache", reply.Header().Get("Cache-Control"))
		must.Eq(t, `{"layers":[`+
			`{"id":"mod:zones","name":"Zones","colour":"#e8801a","areas":[]},`+
			`{"id":"mod:claims","name":"Claims","areas":[`+
			`{"dimension":"minecraft:overworld","name":"Home","rectangles":[[0,0,15,15]]}]}]}`+"\n",
			reply.Body.String())
	})

	t.Run("should give layers the names and colours that the config sets", func(t *testing.T) {
		handler, one, _ := newHandler(t)
		must.NoError(t, one.Layers.Replace([]byte(zones)))
		one.Listing.Layers = map[string]world.LayerListing{
			"mod:zones":  {Name: "Mining zones"},
			"mod:claims": {Colour: "#4fa3e0"},
			"mod:gone":   {Name: "Gone"},
		}

		reply := get(handler, "/worlds/one/layers", "")

		must.StrContains(t, reply.Body.String(), `{"id":"mod:zones","name":"Mining zones","colour":"#e8801a"`)
		must.StrContains(t, reply.Body.String(), `{"id":"mod:claims","name":"Claims","colour":"#4fa3e0"`)
		must.StrNotContains(t, reply.Body.String(), "Gone")
	})

	t.Run("should list none if the world's layers aren't shown", func(t *testing.T) {
		handler, one, _ := newHandler(t)
		must.NoError(t, one.Layers.Replace([]byte(zones)))
		one.ShowsLayers = false

		must.Eq(t, `{"layers":[]}`+"\n", get(handler, "/worlds/one/layers", "").Body.String())
	})

	t.Run("should list none before the connector's sent them", func(t *testing.T) {
		handler, _, _ := newHandler(t)

		must.Eq(t, `{"layers":[]}`+"\n", get(handler, "/worlds/one/layers", "").Body.String())
	})
}
