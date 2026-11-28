//go:build js && wasm

package main

import (
	"context"

	"github.com/iJ03l/nearstarter/services/api/internal/judge"
	"github.com/iJ03l/nearstarter/services/api/internal/server"
	"github.com/iJ03l/nearstarter/services/api/internal/store"
	"github.com/syumai/workers-go"
	"github.com/syumai/workers-go/cloudflare"
	"github.com/syumai/workers-go/cloudflare/kv"
)

func main() {
	st := store.NewD1SQLStore("DB")
	je := judge.NewEngine(st)

	// Bind Cloudflare KV global edge cache for uploaded 1-AI-Judge verdicts (Free Tier)
	if ns, err := kv.NewNamespace("AI_JUDGE_CACHE"); err == nil {
		je.SetNativeKV(
			func(_ context.Context, key string) (string, bool) {
				v, err := ns.GetString(key, nil)
				if err != nil || v == "" || v == "<null>" || v == "null" || v == "undefined" {
					return "", false
				}
				return v, true
			},
			func(_ context.Context, key, val string) {
				_ = ns.PutString(key, val, nil)
			},
		)
	}

	api := server.New(st, je)
	if key := cloudflare.Getenv("ADMIN_UPLOAD_KEY"); key != "" {
		api.SetAdminUploadKey(key)
	}
	workers.Serve(api)
}
