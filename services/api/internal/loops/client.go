package loops

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"
)

const (
	BaseURL        = "https://www.loops.house"
	NearEventSlug  = "near-hackathon"
	defaultTimeout = 25 * time.Second
)

// ListRow represents a single project entry returned by loops.house explore-projects listing pages.
type ListRow struct {
	ID             string   `json:"id"`
	Slug           string   `json:"slug"`
	Name           string   `json:"name"`
	Tagline        string   `json:"tagline"`
	Pitch          string   `json:"pitch"`
	LogoURL        string   `json:"logoUrl"`
	ScreenshotURLs []string `json:"screenshotUrls"`
	SubmittedAt    string   `json:"submittedAt"`
	EventID        string   `json:"eventId"`
	EventName      string   `json:"eventName"`
	EventSlug      string   `json:"eventSlug"`
	EventType      string   `json:"eventType"`
	IsWinner       bool     `json:"isWinner"`
}

// TeamMember represents a team member from a project detail page.
type TeamMember struct {
	ID      string `json:"id"`
	Name    string `json:"name"`
	Role    string `json:"role"`
	IsOwner bool   `json:"isOwner"`
}

// ProjectDetail holds the full enriched project metadata from loops.house.
type ProjectDetail struct {
	ID             string       `json:"id"`
	Slug           string       `json:"slug"`
	Name           string       `json:"name"`
	Tagline        string       `json:"tagline"`
	Pitch          string       `json:"pitch"`
	Description    string       `json:"description"`
	LogoURL        string       `json:"logoUrl"`
	ScreenshotURLs []string     `json:"screenshotUrls"`
	RepoURL        string       `json:"repoUrl"`
	DemoURL        string       `json:"demoUrl"`
	VideoURL       string       `json:"videoUrl"`
	Links          []string     `json:"links"`
	Team           []TeamMember `json:"team"`
	WonBounties    []string     `json:"wonBounties"`
	SubmittedAt    string       `json:"submittedAt"`
	EventSlug      string       `json:"eventSlug"`
	EventName      string       `json:"eventName"`
	IsWinner       bool         `json:"isWinner"`
	LoopsURL       string       `json:"loopsUrl"`
	Enriched       bool         `json:"enriched"`
}

// ListPageResult holds one page of project rows plus pagination totals.
type ListPageResult struct {
	Rows     []ListRow
	Total    int
	Page     int
	PageSize int
}

// Client fetches NEAR Hackathon projects and details from loops.house.
type Client struct {
	httpClient *http.Client
	baseURL    string
}

func NewClient() *Client {
	transport := &http.Transport{
		MaxIdleConns:        100,
		MaxIdleConnsPerHost: 64,
		IdleConnTimeout:     60 * time.Second,
	}
	return &Client{
		httpClient: &http.Client{
			Transport: transport,
			Timeout:   defaultTimeout,
		},
		baseURL: BaseURL,
	}
}

var nextFPushRe = regexp.MustCompile(`self\.__next_f\.push\(\[1,"((?:[^"\\]|\\.)*)"\]\)`)

// extractFlightStream concatenates all Next.js RSC Flight payload string chunks from HTML.
func extractFlightStream(html string) string {
	matches := nextFPushRe.FindAllStringSubmatch(html, -1)
	if len(matches) == 0 {
		return ""
	}
	var sb strings.Builder
	for _, m := range matches {
		unquoted, err := strconv.Unquote(`"` + m[1] + `"`)
		if err != nil {
			continue
		}
		sb.WriteString(unquoted)
	}
	return sb.String()
}

// parseFlightTextChunks parses Flight text chunk definitions like "20:T7cf,<content>"
// where the text payload follows in the stream.
func parseFlightTextChunks(stream string) map[string]string {
	chunks := make(map[string]string)
	pos := 0
	for pos < len(stream) {
		// Look for "<hex-id>:T<hex-len>," at line starts
		lineEnd := strings.IndexByte(stream[pos:], '\n')
		var line string
		if lineEnd == -1 {
			line = stream[pos:]
		} else {
			line = stream[pos : pos+lineEnd]
		}
		if colon := strings.IndexByte(line, ':'); colon > 0 && colon+2 < len(line) && line[colon+1] == 'T' {
			id := line[:colon]
			rest := line[colon+2:]
			if comma := strings.IndexByte(rest, ','); comma > 0 {
				hexLenStr := rest[:comma]
				if byteLen, err := strconv.ParseInt(hexLenStr, 16, 64); err == nil && byteLen >= 0 {
					dataStart := pos + colon + 2 + comma + 1
					dataEnd := dataStart + int(byteLen)
					if dataEnd <= len(stream) {
						chunks[id] = stream[dataStart:dataEnd]
						pos = dataEnd
						continue
					}
				}
			}
		}
		if lineEnd == -1 {
			break
		}
		pos += lineEnd + 1
	}
	return chunks
}

// extractJSONObjectAt finds a balanced JSON object starting at startIdx (which must point to '{').
func extractJSONObjectAt(s string, startIdx int) (string, error) {
	if startIdx < 0 || startIdx >= len(s) || s[startIdx] != '{' {
		return "", errors.New("startIdx does not point to '{'")
	}
	depth := 0
	inStr := false
	escaped := false
	for i := startIdx; i < len(s); i++ {
		ch := s[i]
		if inStr {
			if escaped {
				escaped = false
			} else if ch == '\\' {
				escaped = true
			} else if ch == '"' {
				inStr = false
			}
			continue
		}
		switch ch {
		case '"':
			inStr = true
		case '{':
			depth++
		case '}':
			depth--
			if depth == 0 {
				return s[startIdx : i+1], nil
			}
		}
	}
	return "", errors.New("unbalanced json object")
}

func (c *Client) fetchHTML(ctx context.Context, targetURL string) (string, error) {
	var lastErr error
	for attempt := 0; attempt < 4; attempt++ {
		if attempt > 0 {
			backoff := time.Duration(attempt*attempt) * 400 * time.Millisecond
			select {
			case <-ctx.Done():
				return "", ctx.Err()
			case <-time.After(backoff):
			}
		}
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, targetURL, nil)
		if err != nil {
			return "", err
		}
		req.Header.Set("User-Agent", "NearstarterBot/1.0 (+https://github.com/iJ03l/nearstarter)")
		req.Header.Set("Accept", "text/html,application/xhtml+xml")

		resp, err := c.httpClient.Do(req)
		if err != nil {
			lastErr = err
			continue
		}
		body, readErr := io.ReadAll(resp.Body)
		resp.Body.Close()
		if readErr != nil {
			lastErr = readErr
			continue
		}
		if resp.StatusCode == http.StatusTooManyRequests || resp.StatusCode >= 500 {
			lastErr = fmt.Errorf("HTTP %d from %s", resp.StatusCode, targetURL)
			continue
		}
		if resp.StatusCode != http.StatusOK {
			return "", fmt.Errorf("HTTP %d from %s", resp.StatusCode, targetURL)
		}
		return string(body), nil
	}
	return "", lastErr
}

// FetchListPage fetches one paginated page of projects for the given event slug (e.g. "near-hackathon").
func (c *Client) FetchListPage(ctx context.Context, eventSlug string, page int) (*ListPageResult, error) {
	u := fmt.Sprintf("%s/explore-projects?event=%s&page=%d", c.baseURL, eventSlug, page)
	html, err := c.fetchHTML(ctx, u)
	if err != nil {
		return nil, err
	}
	stream := extractFlightStream(html)
	marker := `"initial":{"rows":`
	idx := strings.Index(stream, marker)
	if idx == -1 {
		return nil, fmt.Errorf("could not locate initial rows payload on page %d", page)
	}
	objStart := idx + len(`"initial":`)
	rawJSON, err := extractJSONObjectAt(stream, objStart)
	if err != nil {
		return nil, fmt.Errorf("extract initial json page %d: %w", page, err)
	}

	var parsed struct {
		Rows     []ListRow `json:"rows"`
		Total    int       `json:"total"`
		Page     int       `json:"page"`
		PageSize int       `json:"pageSize"`
	}
	if err := json.Unmarshal([]byte(rawJSON), &parsed); err != nil {
		return nil, fmt.Errorf("unmarshal initial json page %d: %w", page, err)
	}

	for i := range parsed.Rows {
		parsed.Rows[i].SubmittedAt = strings.TrimPrefix(parsed.Rows[i].SubmittedAt, "$D")
	}
	return &ListPageResult{
		Rows:     parsed.Rows,
		Total:    parsed.Total,
		Page:     parsed.Page,
		PageSize: parsed.PageSize,
	}, nil
}

func resolveFlightRef(val string, chunks map[string]string) string {
	val = strings.TrimSpace(val)
	if val == "$undefined" || val == "$null" {
		return ""
	}
	if strings.HasPrefix(val, "$") && len(val) > 1 {
		refID := val[1:]
		if resolved, ok := chunks[refID]; ok {
			return resolved
		}
	}
	return val
}

// FetchProjectDetail fetches and parses full project details (description, GitHub URL, demo URL, team) from loops.house.
func (c *Client) FetchProjectDetail(ctx context.Context, row ListRow) (*ProjectDetail, error) {
	u := fmt.Sprintf("%s/explore-projects/%s", c.baseURL, row.Slug)
	html, err := c.fetchHTML(ctx, u)
	if err != nil {
		return nil, err
	}
	stream := extractFlightStream(html)
	chunks := parseFlightTextChunks(stream)

	detail := &ProjectDetail{
		ID:             row.ID,
		Slug:           row.Slug,
		Name:           row.Name,
		Tagline:        row.Tagline,
		Pitch:          row.Pitch,
		LogoURL:        row.LogoURL,
		ScreenshotURLs: row.ScreenshotURLs,
		SubmittedAt:    strings.TrimPrefix(row.SubmittedAt, "$D"),
		EventSlug:      row.EventSlug,
		EventName:      row.EventName,
		IsWinner:       row.IsWinner,
		LoopsURL:       u,
	}

	marker := `{"detail":{"summary":`
	idx := strings.Index(stream, marker)
	if idx == -1 {
		return detail, nil
	}
	rawJSON, err := extractJSONObjectAt(stream, idx)
	if err != nil {
		return detail, nil
	}

	var wrapper struct {
		Detail struct {
			Summary struct {
				PublicID string `json:"publicId"`
				Title    string `json:"title"`
				Tagline  string `json:"tagline"`
				Pitch    string `json:"pitch"`
			} `json:"summary"`
			Submission struct {
				Title       string   `json:"title"`
				Pitch       string   `json:"pitch"`
				Description string   `json:"description"`
				Links       []string `json:"links"`
			} `json:"submission"`
			LogoURL        string   `json:"logoUrl"`
			ScreenshotURLs []string `json:"screenshotUrls"`
			LinkGithub     string   `json:"linkGithub"`
			LinkWeb        string   `json:"linkWeb"`
			LinkVideo      string   `json:"linkVideo"`
			WonBounties    []any    `json:"wonBounties"`
		} `json:"detail"`
		Team []struct {
			ID      string `json:"id"`
			Name    string `json:"name"`
			Role    string `json:"role"`
			IsOwner bool   `json:"isOwner"`
		} `json:"team"`
	}

	if err := json.Unmarshal([]byte(rawJSON), &wrapper); err != nil {
		return detail, nil
	}

	if wrapper.Detail.Summary.Title != "" {
		detail.Name = resolveFlightRef(wrapper.Detail.Summary.Title, chunks)
	}
	if wrapper.Detail.Summary.Tagline != "" {
		detail.Tagline = resolveFlightRef(wrapper.Detail.Summary.Tagline, chunks)
	}
	if wrapper.Detail.Submission.Pitch != "" {
		detail.Pitch = resolveFlightRef(wrapper.Detail.Submission.Pitch, chunks)
	}
	detail.Description = resolveFlightRef(wrapper.Detail.Submission.Description, chunks)
	if detail.Description == "" {
		detail.Description = detail.Pitch
	}
	if wrapper.Detail.LogoURL != "" && wrapper.Detail.LogoURL != "$undefined" {
		detail.LogoURL = wrapper.Detail.LogoURL
	}
	if len(wrapper.Detail.ScreenshotURLs) > 0 {
		detail.ScreenshotURLs = wrapper.Detail.ScreenshotURLs
	}
	detail.RepoURL = resolveFlightRef(wrapper.Detail.LinkGithub, chunks)
	detail.DemoURL = resolveFlightRef(wrapper.Detail.LinkWeb, chunks)
	detail.VideoURL = resolveFlightRef(wrapper.Detail.LinkVideo, chunks)
	for _, l := range wrapper.Detail.Submission.Links {
		rl := resolveFlightRef(l, chunks)
		if rl != "" {
			detail.Links = append(detail.Links, rl)
		}
	}
	if detail.RepoURL == "" {
		for _, l := range detail.Links {
			if strings.Contains(strings.ToLower(l), "github.com/") {
				detail.RepoURL = l
				break
			}
		}
	}
	if detail.DemoURL == "" {
		for _, l := range detail.Links {
			if l != detail.RepoURL {
				detail.DemoURL = l
				break
			}
		}
	}
	for _, tm := range wrapper.Team {
		detail.Team = append(detail.Team, TeamMember{
			ID:      tm.ID,
			Name:    resolveFlightRef(tm.Name, chunks),
			Role:    resolveFlightRef(tm.Role, chunks),
			IsOwner: tm.IsOwner,
		})
	}
	for _, wb := range wrapper.Detail.WonBounties {
		if s, ok := wb.(string); ok && s != "" {
			detail.WonBounties = append(detail.WonBounties, s)
		} else if m, ok := wb.(map[string]any); ok {
			if n, ok := m["name"].(string); ok && n != "" {
				detail.WonBounties = append(detail.WonBounties, n)
			}
		}
	}
	detail.Enriched = true
	return detail, nil
}
