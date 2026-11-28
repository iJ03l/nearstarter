package store

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"time"
)

// D1Client executes parameterized SQL statements directly against Cloudflare D1 via the Cloudflare REST API
// (or through the Edge Worker bridge when running inside Cloudflare Containers).
type D1Client struct {
	accountID  string
	databaseID string
	apiToken   string
	bridgeURL  string
	httpClient *http.Client
}

// NewD1Client creates a Cloudflare D1 client. If bridgeURL is set (e.g. from the Cloudflare Container gateway),
// queries route through the Worker's native D1 binding; otherwise they use the Cloudflare D1 REST API.
func NewD1Client(accountID, databaseID, apiToken, bridgeURL string) *D1Client {
	return &D1Client{
		accountID:  accountID,
		databaseID: databaseID,
		apiToken:   apiToken,
		bridgeURL:  bridgeURL,
		httpClient: &http.Client{Timeout: 20 * time.Second},
	}
}

type d1QueryRequest struct {
	SQL    string `json:"sql"`
	Params []any  `json:"params,omitempty"`
}

type d1QueryResponse struct {
	Success bool `json:"success"`
	Result  []struct {
		Results []map[string]any `json:"results"`
		Success bool             `json:"success"`
	} `json:"result"`
	Errors []struct {
		Code    int    `json:"code"`
		Message string `json:"message"`
	} `json:"errors"`
}

// Query executes a parameterized SQL query against Cloudflare D1 and returns rows as JSON maps.
func (c *D1Client) Query(ctx context.Context, sqlQuery string, params ...any) ([]map[string]any, error) {
	payload, err := json.Marshal(d1QueryRequest{SQL: sqlQuery, Params: params})
	if err != nil {
		return nil, err
	}

	target := fmt.Sprintf("https://api.cloudflare.com/client/v4/accounts/%s/d1/database/%s/query", c.accountID, c.databaseID)
	if c.bridgeURL != "" {
		target = c.bridgeURL + "/_internal/d1/query"
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, target, bytes.NewReader(payload))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	if c.apiToken != "" {
		req.Header.Set("Authorization", "Bearer "+c.apiToken)
	}

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	body, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, err
	}
	if resp.StatusCode >= 400 {
		return nil, fmt.Errorf("D1 HTTP %d: %s", resp.StatusCode, string(body))
	}

	var parsed d1QueryResponse
	if err := json.Unmarshal(body, &parsed); err != nil {
		return nil, err
	}
	if !parsed.Success || len(parsed.Result) == 0 {
		if len(parsed.Errors) > 0 {
			return nil, fmt.Errorf("D1 error %d: %s", parsed.Errors[0].Code, parsed.Errors[0].Message)
		}
		return nil, fmt.Errorf("D1 query returned empty result")
	}
	return parsed.Result[0].Results, nil
}
