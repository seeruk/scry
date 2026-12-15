package clock

import (
	"testing"
	"time"

	"github.com/shoenig/test/must"
)

func TestStore_Times(t *testing.T) {
	t.Run("should have no times before the connector sends them", func(t *testing.T) {
		must.SliceEmpty(t, NewStore().Times())
	})

	t.Run("should move each clock on by how fast it's going", func(t *testing.T) {
		store := NewStore()
		sentAt := time.Date(2026, 12, 15, 12, 0, 0, 0, time.UTC)
		store.now = func() time.Time { return sentAt }
		sent := `{"clocks":[` +
			`{"id":"minecraft:overworld","ticks":1000,"ticks_per_second":20},` +
			`{"id":"minecraft:the_end","ticks":500,"ticks_per_second":0}]}`
		must.NoError(t, store.Replace([]byte(sent)))

		store.now = func() time.Time { return sentAt.Add(3 * time.Second) }

		must.Eq(t, []Time{
			{ID: "minecraft:overworld", Ticks: 1060, TicksPerSecond: 20},
			{ID: "minecraft:the_end", Ticks: 500, TicksPerSecond: 0},
		}, store.Times())
	})
}

func TestStore_Replace_damaged(t *testing.T) {
	store := NewStore()
	for _, data := range []string{
		`not json`,
		`{"clocks":[{"ticks":1000,"ticks_per_second":20}]}`,
		`{"clocks":[{"id":"minecraft:overworld","ticks":1000,"ticks_per_second":-20}]}`,
	} {
		must.ErrorIs(t, store.Replace([]byte(data)), ErrDamaged, must.Sprint(data))
	}
	must.SliceEmpty(t, store.Times())
}
