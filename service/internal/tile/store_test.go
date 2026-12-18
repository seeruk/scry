package tile

import (
	"bytes"
	"compress/gzip"
	"context"
	"os"
	"path/filepath"
	"slices"
	"sync"
	"testing"
	"time"

	"github.com/seeruk/scry/service/internal/chunk"
	"github.com/seeruk/scry/service/internal/storage"
	"github.com/shoenig/test/must"
)

func TestPosOf(t *testing.T) {
	tests := map[chunk.Pos]Pos{
		{X: 0, Z: 7}:   {X: 0, Z: 0},
		{X: 8, Z: -1}:  {X: 1, Z: -1},
		{X: -8, Z: -9}: {X: -1, Z: -2},
	}
	for pos, want := range tests {
		must.Eq(t, want, PosOf(pos))
	}
}

func TestStore_ReplaceChunks(t *testing.T) {
	t.Run("should store each tile's chunks in its own file", func(t *testing.T) {
		store, folder := openStore(t)
		first, second, third := chunkAt(0, 0, "a"), chunkAt(7, 7, "a"), chunkAt(-1, -33, "a")

		must.NoError(t, errOf(store.ReplaceChunks(t.Context(), "overworld", messageOf(second, third, first))))

		must.Eq(t, messageOf(first, second), readTile(t, folder, "maps/overworld/r.0.0/t.0.0.gz"))
		must.Eq(t, messageOf(third), readTile(t, folder, "maps/overworld/r.-1.-2/t.-1.-5.gz"))
	})

	t.Run("should keep a tile's other chunks", func(t *testing.T) {
		store, folder := openStore(t)
		kept, replaced, replacement := chunkAt(1, 0, "a"), chunkAt(2, 0, "a"), chunkAt(2, 0, "b")

		must.NoError(t, errOf(store.ReplaceChunks(t.Context(), "overworld", messageOf(kept, replaced))))
		must.NoError(t, errOf(store.ReplaceChunks(t.Context(), "overworld", messageOf(replacement))))

		must.Eq(t, messageOf(kept, replacement), readTile(t, folder, "maps/overworld/r.0.0/t.0.0.gz"))
	})

	t.Run("should say which tiles changed, and leave the rest as they were", func(t *testing.T) {
		store, folder := openStore(t)
		same, different := chunkAt(1, 0, "a"), chunkAt(9, 0, "a")
		must.NoError(t, errOf(store.ReplaceChunks(t.Context(), "overworld", messageOf(same, different))))
		file := filepath.Join(folder, "maps/overworld/r.0.0/t.0.0.gz")
		old := time.Now().Add(-time.Hour)
		must.NoError(t, os.Chtimes(file, old, old))

		changed, err := store.ReplaceChunks(t.Context(), "overworld", messageOf(same, chunkAt(9, 0, "b")))

		must.NoError(t, err)
		must.Eq(t, []Pos{{X: 1, Z: 0}}, changed)
		info, err := os.Stat(file)
		must.NoError(t, err)
		must.Eq(t, old.Unix(), info.ModTime().Unix())
	})

	t.Run("should keep chunks at the same height when the world's lowest Y changes", func(t *testing.T) {
		deeper, shallower := messageOf(chunkAt(1, 0, "a")), messageOf(chunkAt(2, 0, "b"))
		deeper.Chunks[0].Blocks[0].Y = -100
		deeper.MinY = -128
		want := chunk.Message{MinY: -128, Chunks: slices.Concat(deeper.Chunks, shallower.Chunks)}

		for _, messages := range [][]chunk.Message{{deeper, shallower}, {shallower, deeper}} {
			store, folder := openStore(t)
			for _, message := range messages {
				must.NoError(t, errOf(store.ReplaceChunks(t.Context(), "overworld", message)))
			}
			must.Eq(t, want, readTile(t, folder, "maps/overworld/r.0.0/t.0.0.gz"))
		}
	})

	t.Run("should replace a damaged tile", func(t *testing.T) {
		store, folder := openStore(t)
		replacement := chunkAt(0, 0, "a")
		file := filepath.Join(folder, "maps/overworld/r.0.0/t.0.0.gz")
		must.NoError(t, os.MkdirAll(filepath.Dir(file), 0o750))
		must.NoError(t, os.WriteFile(file, []byte("damaged"), 0o600))

		must.NoError(t, errOf(store.ReplaceChunks(t.Context(), "overworld", messageOf(replacement))))

		must.Eq(t, messageOf(replacement), readTile(t, folder, "maps/overworld/r.0.0/t.0.0.gz"))
	})

	t.Run("should not replace a tile from a newer version", func(t *testing.T) {
		store, folder := openStore(t)
		file := filepath.Join(folder, "maps/overworld/r.0.0/t.0.0.gz")
		newer := writeZipped(t, file, []byte{99})

		err := errOf(store.ReplaceChunks(t.Context(), "overworld", messageOf(chunkAt(0, 0, "a"))))

		must.ErrorIs(t, err, chunk.ErrVersion)
		data, err := os.ReadFile(file)
		must.NoError(t, err)
		must.Eq(t, newer, data)
	})

	t.Run("should keep the old tile if the new one can't be written", func(t *testing.T) {
		store, folder := openStore(t)
		before := chunkAt(0, 0, "a")
		must.NoError(t, errOf(store.ReplaceChunks(t.Context(), "overworld", messageOf(before))))
		// Nothing can be written to a file where there's a folder
		must.NoError(t, os.Mkdir(filepath.Join(folder, "maps/overworld/r.0.0/t.0.0.gz.tmp"), 0o750))

		must.Error(t, errOf(store.ReplaceChunks(t.Context(), "overworld", messageOf(chunkAt(0, 0, "b")))))
		must.Eq(t, messageOf(before), readTile(t, folder, "maps/overworld/r.0.0/t.0.0.gz"))
	})

	t.Run("should keep every chunk when they're sent at the same time", func(t *testing.T) {
		store, folder := openStore(t)

		var sending sync.WaitGroup
		for x := range chunksWide {
			sending.Go(func() {
				must.NoError(t, errOf(store.ReplaceChunks(t.Context(), "overworld", messageOf(chunkAt(x, 0, "a")))))
			})
		}
		sending.Wait()

		must.Len(t, chunksWide, readTile(t, folder, "maps/overworld/r.0.0/t.0.0.gz").Chunks)
	})

	t.Run("should refuse map IDs that aren't safe as a folder's name", func(t *testing.T) {
		store, folder := openStore(t)

		for _, id := range []string{"", ".", "..", "../maps", "a/b", `a\b`, "Overworld"} {
			must.ErrorIs(t, errOf(store.ReplaceChunks(t.Context(), id, messageOf(chunkAt(0, 0, "a")))), ErrMapID)
		}
		must.DirNotExists(t, filepath.Join(folder, "maps"))
	})

	t.Run("should store nothing once its context is cancelled", func(t *testing.T) {
		store, folder := openStore(t)
		ctx, cancel := context.WithCancel(t.Context())
		cancel()

		must.ErrorIs(t, errOf(store.ReplaceChunks(ctx, "overworld", messageOf(chunkAt(0, 0, "a")))), context.Canceled)
		must.DirNotExists(t, filepath.Join(folder, "maps"))
	})
}

func openStore(t *testing.T) (*Store, string) {
	t.Helper()

	folder := t.TempDir()
	opened, err := storage.OpenFolder(folder)
	must.NoError(t, err)
	return NewStore(opened), folder
}

func readTile(t *testing.T, folder, file string) chunk.Message {
	t.Helper()

	data, err := os.ReadFile(filepath.Join(folder, file))
	must.NoError(t, err)
	message, err := chunk.Unmarshal(data)
	must.NoError(t, err)
	return message
}

// writeZipped writes data to a file, compressed with gzip, and returns what it wrote.
func writeZipped(t *testing.T, file string, data []byte) []byte {
	t.Helper()

	var out bytes.Buffer
	writer := gzip.NewWriter(&out)
	_, err := writer.Write(data)
	must.NoError(t, err)
	must.NoError(t, writer.Close())
	must.NoError(t, os.MkdirAll(filepath.Dir(file), 0o750))
	must.NoError(t, os.WriteFile(file, out.Bytes(), 0o600))
	return out.Bytes()
}

func messageOf(chunks ...chunk.Chunk) chunk.Message {
	return chunk.Message{MinY: -64, Chunks: chunks}
}

// chunkAt returns a chunk with a block of the given state in it.
func chunkAt(x, z int, state string) chunk.Chunk {
	return chunk.Chunk{
		Pos:    chunk.Pos{X: x, Z: z},
		Biomes: [256]string(slices.Repeat([]string{"minecraft:plains"}, 256)),
		Blocks: []chunk.Block{{X: 1, Y: 64, Z: 2, State: state, Sides: chunk.Up}},
		Light:  []byte{0xF0},
	}
}

// errOf returns the error from replacing chunks
func errOf(_ []Pos, err error) error {
	return err
}

func TestStore_Times(t *testing.T) {
	t.Run("should give when each tile was written, leaving out other files", func(t *testing.T) {
		store, folder := openStore(t)
		must.NoError(t, errOf(store.ReplaceChunks(t.Context(), "overworld", messageOf(chunkAt(9, -1, "a")))))
		file := filepath.Join(folder, "maps/overworld/r.0.-1/t.1.-1.gz")
		written := time.Now().Add(-time.Hour).Truncate(time.Second)
		must.NoError(t, os.Chtimes(file, written, written))
		must.NoError(t, os.WriteFile(file+".tmp", []byte("being written"), 0o600))

		times, err := store.Times("overworld")

		must.NoError(t, err)
		must.MapLen(t, 1, times)
		must.True(t, written.Equal(times[Pos{X: 1, Z: -1}]))
	})
}
