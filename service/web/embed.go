// Package web has the page that visitors see maps on.
package web

import (
	"embed"
	"io/fs"
)

// Its .gitkeep is in git, so that the service can still be built without the page
//
//go:embed all:dist
var dist embed.FS

// Page returns the page's files. There's no index.html if it hasn't been built.
func Page() fs.FS {
	page, err := fs.Sub(dist, "dist")
	if err != nil {
		panic(err) // It only fails if the folder's name isn't valid
	}
	return page
}
