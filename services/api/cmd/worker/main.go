//go:build js && wasm

package main

import (
	"context"
	"fmt"
	"syscall/js"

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

	if model := cloudflare.Getenv("WORKERS_AI_MODEL"); model != "" {
		je.SetWorkersAIModel(model)
	}

	// Bind Cloudflare KV global edge cache for 1-AI-Judge verdicts (Free Tier compatible)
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

	// Bind Cloudflare Workers AI (Free daily neurons) for the 1 canonical AI Judge
	if aiBinding := cloudflare.GetBinding("AI"); !aiBinding.IsUndefined() && !aiBinding.IsNull() {
		je.SetNativeAI(func(_ context.Context, model, systemPrompt, userPrompt string) (string, error) {
			return runWorkersAI(aiBinding, model, systemPrompt, userPrompt)
		})
	}

	api := server.New(st, je)
	workers.Serve(api)
}

func runWorkersAI(aiBinding js.Value, model, systemPrompt, userPrompt string) (string, error) {
	msgSys := js.Global().Get("Object").New()
	msgSys.Set("role", "system")
	msgSys.Set("content", systemPrompt)

	msgUser := js.Global().Get("Object").New()
	msgUser.Set("role", "user")
	msgUser.Set("content", userPrompt)

	messages := js.Global().Get("Array").New(msgSys, msgUser)
	opts := js.Global().Get("Object").New()
	opts.Set("messages", messages)
	opts.Set("max_tokens", 1200)

	promise := aiBinding.Call("run", model, opts)
	val, err := awaitJSPromise(promise)
	if err != nil {
		return "", err
	}
	if resp := val.Get("response"); !resp.IsUndefined() && !resp.IsNull() {
		return resp.String(), nil
	}
	if choices := val.Get("choices"); !choices.IsUndefined() && !choices.IsNull() && choices.Length() > 0 {
		msg := choices.Index(0).Get("message")
		if !msg.IsUndefined() && !msg.IsNull() {
			content := msg.Get("content")
			if !content.IsUndefined() && !content.IsNull() {
				return content.String(), nil
			}
		}
	}
	return "", fmt.Errorf("empty Workers AI response")
}

func awaitJSPromise(p js.Value) (js.Value, error) {
	ch := make(chan struct {
		val js.Value
		err error
	}, 1)

	var onFulfilled, onRejected js.Func
	onFulfilled = js.FuncOf(func(_ js.Value, args []js.Value) any {
		defer onFulfilled.Release()
		defer onRejected.Release()
		var v js.Value
		if len(args) > 0 {
			v = args[0]
		}
		ch <- struct {
			val js.Value
			err error
		}{val: v}
		return nil
	})
	onRejected = js.FuncOf(func(_ js.Value, args []js.Value) any {
		defer onFulfilled.Release()
		defer onRejected.Release()
		msg := "promise rejected"
		if len(args) > 0 {
			msg = args[0].String()
		}
		ch <- struct {
			val js.Value
			err error
		}{err: fmt.Errorf("workers-ai: %s", msg)}
		return nil
	})

	p.Call("then", onFulfilled, onRejected)
	res := <-ch
	return res.val, res.err
}
