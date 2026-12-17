package internal

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/shoenig/test/must"
)

func TestContainer_Handler(t *testing.T) {
	t.Run("should have the connector's routes, with the key from the config", func(t *testing.T) {
		config := DefaultConfig()
		config.Worlds = []WorldConfig{{ID: "one", Name: "One", Key: "test-key"}}
		config.Storage.Path = t.TempDir()
		handler := NewContainer(config).Handler()

		// Without any chunks, the furthest it can get is being told that they have to be sent with gzip
		for key, want := range map[string]int{
			"test-key": http.StatusUnsupportedMediaType,
			"wrong":    http.StatusUnauthorized,
		} {
			request := httptest.NewRequest(http.MethodPost, "/connector/worlds/one/maps/overworld/chunks", nil)
			request.Header.Set("Authorization", "Bearer "+key)
			reply := httptest.NewRecorder()
			handler.ServeHTTP(reply, request)
			must.Eq(t, want, reply.Code)
		}
	})

	t.Run("should have visitors' routes, without a key", func(t *testing.T) {
		config := DefaultConfig()
		config.Storage.Path = t.TempDir()

		reply := httptest.NewRecorder()
		request := httptest.NewRequest(http.MethodGet, "/worlds", nil)
		NewContainer(config).Handler().ServeHTTP(reply, request)
		must.Eq(t, http.StatusOK, reply.Code)
	})
}
