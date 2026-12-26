/// <reference path="../.astro/types.d.ts" />
/// <reference types="astro/client" />

// lib.dom's CacheStorage wins over the generated Workers one, which has `default`.
interface CacheStorage {
	readonly default: Cache;
}
