package banner

import (
	"testing"

	"github.com/seeruk/scry/service/internal/chunk"
	"github.com/seeruk/scry/service/internal/storage"
	"github.com/seeruk/scry/service/internal/tile"
	"github.com/shoenig/test/must"
)

func TestStore_ReplaceChunks(t *testing.T) {
	t.Run("should keep banners where they are in the world", func(t *testing.T) {
		store := newStore(t)

		must.NoError(t, store.ReplaceChunks(t.Context(), "overworld", message(withBanner(-1, 2, "Home"))))

		banners, err := store.Map("overworld")
		must.NoError(t, err)
		must.Eq(t, []Banner{{X: -13, Y: 70, Z: 37, Colour: "red", Name: "Home"}}, banners)
	})

	t.Run("should replace the banners in the chunks sent, keeping the rest", func(t *testing.T) {
		store := newStore(t)
		must.NoError(t, store.ReplaceChunks(t.Context(), "overworld", message(
			withBanner(0, 0, "Home"), withBanner(1, 0, "Farm"), withBanner(2, 0, "Mine"),
		)))

		must.NoError(t, store.ReplaceChunks(t.Context(), "overworld", message(
			withBanner(0, 0, "Base"), chunk.Chunk{Pos: chunk.Pos{X: 1, Z: 0}},
		)))

		banners, err := store.Map("overworld")
		must.NoError(t, err)
		must.Eq(t, []string{"Base", "Mine"}, names(banners))
	})

	t.Run("should keep each map's banners apart", func(t *testing.T) {
		store := newStore(t)
		must.NoError(t, store.ReplaceChunks(t.Context(), "overworld", message(withBanner(0, 0, "Home"))))
		must.NoError(t, store.ReplaceChunks(t.Context(), "caves", message(withBanner(0, 0, "Mine"))))

		banners, err := store.Map("overworld")
		must.NoError(t, err)
		must.Eq(t, []string{"Home"}, names(banners))
	})

	t.Run("should tell listeners only when banners change", func(t *testing.T) {
		store := newStore(t)
		changed, stop := store.Listen()
		defer stop()

		must.NoError(t, store.ReplaceChunks(t.Context(), "overworld", message(withBanner(0, 0, "Home"))))
		must.Eq(t, 1, len(changed))
		<-changed

		must.NoError(t, store.ReplaceChunks(t.Context(), "overworld", message(withBanner(0, 0, "Home"))))
		must.Eq(t, 0, len(changed))
	})

	t.Run("should replace a damaged file", func(t *testing.T) {
		folder, err := storage.OpenFolder(t.TempDir())
		must.NoError(t, err)
		must.NoError(t, folder.Replace("maps/overworld/banners.json", []byte("{")))
		store := NewStore(folder)

		must.NoError(t, store.ReplaceChunks(t.Context(), "overworld", message(withBanner(0, 0, "Home"))))
		banners, err := store.Map("overworld")
		must.NoError(t, err)
		must.Eq(t, []string{"Home"}, names(banners))
	})

	t.Run("should return ErrMapID for a map ID that can't be used", func(t *testing.T) {
		err := newStore(t).ReplaceChunks(t.Context(), "../caves", message())
		must.ErrorIs(t, err, tile.ErrMapID)
	})
}

func TestStore_Map(t *testing.T) {
	t.Run("should have no banners for a map with none stored", func(t *testing.T) {
		banners, err := newStore(t).Map("overworld")
		must.NoError(t, err)
		must.SliceEmpty(t, banners)
	})

	t.Run("should have no banners for a map whose file is damaged", func(t *testing.T) {
		folder, err := storage.OpenFolder(t.TempDir())
		must.NoError(t, err)
		must.NoError(t, folder.Replace("maps/overworld/banners.json", []byte("{")))

		banners, err := NewStore(folder).Map("overworld")
		must.NoError(t, err)
		must.SliceEmpty(t, banners)
	})
}

func newStore(t *testing.T) *Store {
	t.Helper()
	folder, err := storage.OpenFolder(t.TempDir())
	must.NoError(t, err)
	return NewStore(folder)
}

func message(chunks ...chunk.Chunk) chunk.Message {
	return chunk.Message{MinY: -64, Chunks: chunks}
}

// withBanner returns a chunk with a red banner as its second block, at 3, 70, and 5 in the chunk
func withBanner(x, z int, name string) chunk.Chunk {
	return chunk.Chunk{
		Pos: chunk.Pos{X: x, Z: z},
		Blocks: []chunk.Block{
			{X: 3, Y: 69, Z: 5, State: "minecraft:stone"},
			{X: 3, Y: 70, Z: 5, State: "minecraft:red_banner[rotation=0]"},
		},
		Banners: []chunk.Banner{{Block: 1, Colour: "red", Name: name}},
	}
}

func names(banners []Banner) []string {
	var names []string
	for _, banner := range banners {
		names = append(names, banner.Name)
	}
	return names
}
