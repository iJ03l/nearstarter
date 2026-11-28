//go:build js && wasm

package httpcli

import (
	"net/http"

	"github.com/syumai/workers-go/cloudflare/fetch"
)

// Do executes an outbound HTTP request directly via Cloudflare Workers fetch()
// without pulling net/http.DefaultTransport or crypto/tls into the Wasm binary.
func Do(req *http.Request) (*http.Response, error) {
	rt := fetch.NewClient().HTTPClient(fetch.RedirectModeFollow).Transport
	return rt.RoundTrip(req)
}
