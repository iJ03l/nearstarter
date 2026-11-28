//go:build !js

package httpcli

import (
	"net/http"
	"time"
)

var defaultClient = &http.Client{
	Transport: &http.Transport{
		MaxIdleConns:        100,
		MaxIdleConnsPerHost: 64,
		IdleConnTimeout:     60 * time.Second,
	},
	Timeout: 25 * time.Second,
}

// Do executes an outbound HTTP request using a pooled native Go HTTP/2 client.
func Do(req *http.Request) (*http.Response, error) {
	return defaultClient.Do(req)
}
