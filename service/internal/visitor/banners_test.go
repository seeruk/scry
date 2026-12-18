package visitor

import (
	"net/http"
	"testing"

	"github.com/seeruk/scry/service/internal/chunk"
	"github.com/seeruk/scry/service/internal/world"
	"github.com/shoenig/test/must"
)

func TestHandler_banners(t *testing.T) {
	t.Run("should list the banners on maps that visitors can see", func(t *testing.T) {
		handler, one, _ := newHandler(t)
		storeBanner(t, one, "overworld", "Home")
		storeBanner(t, one, "hidden", "Secret")

		reply := get(handler, "/worlds/one/banners", "")

		must.Eq(t, http.StatusOK, reply.Code)
		must.Eq(t, "no-cache", reply.Header().Get("Cache-Control"))
		must.Eq(t, `{"banners":[{"map":"overworld","x":3,"y":70,"z":5,"colour":"red","name":"Home"}]}`+"\n",
			reply.Body.String())
	})

	t.Run("should list none if the world's banners aren't shown", func(t *testing.T) {
		handler, one, _ := newHandler(t)
		storeBanner(t, one, "overworld", "Home")
		one.ShowsBanners = false

		must.Eq(t, `{"banners":[]}`+"\n", get(handler, "/worlds/one/banners", "").Body.String())
	})
}

// storeBanner stores a red banner with a name on a map, as the connector sends it
func storeBanner(t *testing.T, in *world.World, mapID, name string) {
	t.Helper()

	c := chunk.Chunk{
		Blocks:  []chunk.Block{{X: 3, Y: 70, Z: 5, State: "minecraft:red_banner[rotation=0]", Sides: chunk.Up}},
		Banners: []chunk.Banner{{Block: 0, Colour: "red", Name: name}},
	}
	must.NoError(t, in.Banners.ReplaceChunks(t.Context(), mapID, chunk.Message{Chunks: []chunk.Chunk{c}}))
}
