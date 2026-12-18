package visitor

import (
	"encoding/json"
	"net/http"

	"github.com/seeruk/scry/service/internal/banner"
	"github.com/seeruk/scry/service/internal/world"
)

// listedBanner is a banner marker as visitors see it
type listedBanner struct {
	// MapID is the ID of the map that the banner can be seen on.
	MapID string `json:"map"`
	banner.Banner
}

// serveBanners sends the banners on each of a world's maps that visitors can see, which is none if
// the world's banners aren't shown.
func serveBanners(w http.ResponseWriter, r *http.Request, shown *world.World) {
	listed, err := listBanners(shown)
	if err != nil {
		replyWithError(w, r, err)
		return
	}
	// They change as the world does
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Content-Type", "application/json")
	// Encoding plain fields can't fail, and a failed write can't be replied to
	_ = json.NewEncoder(w).Encode(struct {
		Banners []listedBanner `json:"banners"`
	}{listed})
}

// listBanners returns the banners on each of a world's maps that visitors can see, in the order of
// its maps
func listBanners(shown *world.World) ([]listedBanner, error) {
	listed := []listedBanner{}
	if !shown.ShowsBanners {
		return listed, nil
	}
	maps, err := shown.Maps.List()
	if err != nil {
		return nil, err
	}
	for _, m := range maps {
		banners, err := shown.Banners.Map(m.ID)
		if err != nil {
			return nil, err
		}
		for _, each := range banners {
			listed = append(listed, listedBanner{MapID: m.ID, Banner: each})
		}
	}
	return listed, nil
}
