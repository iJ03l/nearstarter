//go:build js && wasm

package store

import (
	"context"
	"database/sql"
	"database/sql/driver"

	"github.com/syumai/workers-go/cloudflare/d1"
)

// dynamicD1Connector resolves the Cloudflare D1 binding from the active request's RuntimeContext
// on every query so Cloudflare Workers never encounters cross-request I/O errors.
type dynamicD1Connector struct {
	bindingName string
}

func (c *dynamicD1Connector) Connect(ctx context.Context) (driver.Conn, error) {
	conn, err := d1.OpenConnector(c.bindingName)
	if err != nil {
		return nil, err
	}
	return conn.Connect(ctx)
}

func (c *dynamicD1Connector) Driver() driver.Driver {
	return &d1.Driver{}
}

// NewD1SQLStore opens a native Cloudflare D1 database binding via database/sql (Workers Free Tier compatible).
func NewD1SQLStore(bindingName string) *SQLiteStore {
	db := sql.OpenDB(&dynamicD1Connector{bindingName: bindingName})
	// Never retain idle connections across Cloudflare Worker requests
	db.SetMaxIdleConns(0)
	return &SQLiteStore{db: db, useTx: false}
}
