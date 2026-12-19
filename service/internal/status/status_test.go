package status

import (
	"testing"
	"time"

	"github.com/shoenig/test/must"
)

const player = `{"id":"57eaf18c-29d5-3f89-8d99-61bdb8d74279","name":"SeerUK","colour":"#33d6b4"`

func TestStore_Status(t *testing.T) {
	t.Run("should be offline with no clocks before the connector sends a status", func(t *testing.T) {
		must.Eq(t, Status{Online: false, Clocks: []Clock{}}, newStore(Shown{Players: true}).Status())
	})

	t.Run("should move each clock on by how fast it's going", func(t *testing.T) {
		store, sentAt := newStore(Shown{}), time.Date(2026, 12, 15, 12, 0, 0, 0, time.UTC)
		store.now = func() time.Time { return sentAt }
		sent := `{"format":1,"running":true,"clocks":[` +
			`{"id":"minecraft:overworld","ticks":1000,"ticks_per_second":20},` +
			`{"id":"minecraft:the_end","ticks":500,"ticks_per_second":0}]}`
		must.NoError(t, store.Replace([]byte(sent)))

		store.now = func() time.Time { return sentAt.Add(3 * time.Second) }

		must.Eq(t, []Clock{
			{ID: "minecraft:overworld", Ticks: 1060, TicksPerSecond: 20},
			{ID: "minecraft:the_end", Ticks: 500, TicksPerSecond: 0},
		}, store.Status().Clocks)
	})

	t.Run("should stop the clocks when the server's stopping", func(t *testing.T) {
		store, sentAt := newStore(Shown{Players: true}), time.Date(2026, 12, 15, 12, 0, 0, 0, time.UTC)
		store.now = func() time.Time { return sentAt }
		sent := `{"format":1,"running":true,"clocks":[{"id":"minecraft:overworld","ticks":1000,"ticks_per_second":20}],` +
			`"players":[` + player + `}]}`
		must.NoError(t, store.Replace([]byte(sent)))

		store.now = func() time.Time { return sentAt.Add(time.Second) }
		must.NoError(t, store.Replace([]byte(`{"format":1,"running":false}`)))
		store.now = func() time.Time { return sentAt.Add(time.Minute) }

		must.Eq(t, Status{
			Online: false,
			Clocks: []Clock{{ID: "minecraft:overworld", Ticks: 1020, TicksPerSecond: 0}},
		}, store.Status())
	})

	t.Run("should go offline once there's been no status for a while", func(t *testing.T) {
		store := newStore(Shown{})
		store.offlineAfter = 10 * time.Millisecond
		changed, stop := store.Listen()
		defer stop()

		must.NoError(t, store.Replace([]byte(`{"format":1,"running":true}`)))
		<-changed
		must.True(t, store.Status().Online)

		select {
		case <-changed:
			must.False(t, store.Status().Online)
		case <-time.After(5 * time.Second):
			t.Fatal("it didn't go offline")
		}
	})
}

func TestStore_Status_players(t *testing.T) {
	t.Run("should only have players if they're sent and shown", func(t *testing.T) {
		shown, notShown := newStore(Shown{Players: true}), newStore(Shown{})
		for _, store := range []*Store{shown, notShown} {
			must.NoError(t, store.Replace([]byte(`{"format":1,"running":true,"players":[`+player+`}]}`)))
		}
		notSent := newStore(Shown{Players: true})
		must.NoError(t, notSent.Replace([]byte(`{"format":1,"running":true}`)))

		must.SliceLen(t, 1, shown.Status().Players)
		must.Nil(t, notShown.Status().Players)
		must.Nil(t, notSent.Status().Players)
	})

	t.Run("should only have stats if they're shown", func(t *testing.T) {
		shown, notShown := newStore(Shown{Players: true, Stats: true}), newStore(Shown{Players: true})
		sent := `{"format":1,"running":true,"players":[` + player + `,"stats":{"health":20}}]}`
		for _, store := range []*Store{shown, notShown} {
			must.NoError(t, store.Replace([]byte(sent)))
		}

		must.Eq(t, map[string]float64{"health": 20}, shown.Status().Players[0].Stats)
		must.Nil(t, notShown.Status().Players[0].Stats)
	})

	t.Run("should draw players with their skin's face", func(t *testing.T) {
		store := newStore(Shown{Players: true})
		sent := `{"format":1,"running":true,"players":[` + player +
			`,"skin":"http://textures.minecraft.net/texture/1a4af7"}]}`
		must.NoError(t, store.Replace([]byte(sent)))

		must.Eq(t, "1a4af7", store.Status().Players[0].Face)
		must.True(t, store.HasSkin("1a4af7"))
		must.False(t, store.HasSkin("2b5b08"))
	})

	t.Run("should only have the skins of players who are shown", func(t *testing.T) {
		store := newStore(Shown{})
		sent := `{"format":1,"running":true,"players":[` + player +
			`,"skin":"http://textures.minecraft.net/texture/1a4af7"}]}`
		must.NoError(t, store.Replace([]byte(sent)))

		must.False(t, store.HasSkin("1a4af7"))
	})

	t.Run("should draw players without a skin from Mojang with a default one", func(t *testing.T) {
		store := newStore(Shown{Players: true})
		sent := `{"format":1,"running":true,"players":[` + player + `,"skin":"https://example.com/texture/1a4af7"}]}`
		must.NoError(t, store.Replace([]byte(sent)))

		// Java gives 1265757633 for this UUID's hashCode()
		must.Eq(t, "default-9", store.Status().Players[0].Face)
		must.False(t, store.HasSkin("1a4af7"))
	})

	t.Run("should draw players with no face if there are no default skins", func(t *testing.T) {
		store := NewStore(Shown{Players: true}, func() int { return 0 })
		must.NoError(t, store.Replace([]byte(`{"format":1,"running":true,"players":[`+player+`}]}`)))

		must.Eq(t, "", store.Status().Players[0].Face)
	})
}

func TestStore_Replace(t *testing.T) {
	t.Run("should refuse statuses that can't be used", func(t *testing.T) {
		store := newStore(Shown{Players: true})
		for _, data := range []string{
			`not json`,
			`{"format":1,"running":true,"clocks":[{"ticks":1000,"ticks_per_second":20}]}`,
			`{"format":1,"running":true,"clocks":[{"id":"minecraft:overworld","ticks":1000,"ticks_per_second":-20}]}`,
			`{"format":1,"running":true,"players":[{"id":"SeerUK","name":"SeerUK","colour":"#33d6b4"}]}`,
			`{"format":1,"running":true,"players":[` + player + `,"colour":"red"}]}`,
			`{"format":1,"running":true,"players":[` + player + `,"place":{"x":1,"y":2,"z":3}}]}`,
			`{"format":1,"running":true,"players":[` + player + `,"stats":{"":1}}]}`,
		} {
			must.ErrorIs(t, store.Replace([]byte(data)), ErrDamaged, must.Sprint(data))
		}
		must.False(t, store.Status().Online)
	})

	t.Run("should refuse statuses in another version of the format", func(t *testing.T) {
		store := newStore(Shown{})
		for _, data := range []string{`{"running":true}`, `{"format":2,"running":true}`} {
			must.ErrorIs(t, store.Replace([]byte(data)), ErrFormat, must.Sprint(data))
		}
		must.False(t, store.Status().Online)
	})

	t.Run("should refuse statuses that come too often", func(t *testing.T) {
		store, now := newStore(Shown{}), time.Date(2026, 12, 15, 12, 0, 0, 0, time.UTC)
		store.now = func() time.Time { return now }
		for range mostAtOnce {
			must.NoError(t, store.Replace([]byte(`{"format":1,"running":true}`)))
		}

		must.ErrorIs(t, store.Replace([]byte(`{"format":1,"running":true}`)), ErrTooSoon)
		now = now.Add(refillEvery)
		must.NoError(t, store.Replace([]byte(`{"format":1,"running":true}`)))
	})
}

func TestJavaHashCode(t *testing.T) {
	// From Java's UUID.fromString(...).hashCode()
	must.Eq(t, 1265757633, javaHashCode("57eaf18c-29d5-3f89-8d99-61bdb8d74279"))
	must.Eq(t, 3, javaHashCode("00000000-0000-0000-0000-000000000003"))
}

// newStore returns a store for an asset pack with 18 default skins, as the game has
func newStore(shown Shown) *Store {
	return NewStore(shown, func() int { return 18 })
}
