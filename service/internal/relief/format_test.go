package relief

import (
	"bytes"
	"compress/gzip"
	"io"
	"testing"

	"github.com/shoenig/test/must"
)

func zipped(t *testing.T, data []byte) []byte {
	t.Helper()

	var out bytes.Buffer
	writer := gzip.NewWriter(&out)
	_, err := writer.Write(data)
	must.NoError(t, err)
	must.NoError(t, writer.Close())
	return out.Bytes()
}

func unzipped(t *testing.T, data []byte) []byte {
	t.Helper()

	reader, err := gzip.NewReader(bytes.NewReader(data))
	must.NoError(t, err)
	unzipped, err := io.ReadAll(reader)
	must.NoError(t, err)
	return unzipped
}
