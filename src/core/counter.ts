// How many MCP tool calls were made, kept in one SQLite-backed Durable Object: one total per tool name and nothing
// else (no address, argument, URL or user data). A counter that fails never fails the call it was counting.

interface Sql {
	exec(query: string, ...bindings: unknown[]): Iterable<Record<string, unknown>>;
}

export class CallCounter {
	private sql: Sql;

	constructor(state: { storage: { sql: unknown } }) {
		this.sql = state.storage.sql as Sql;
		this.sql.exec("CREATE TABLE IF NOT EXISTS calls (tool TEXT PRIMARY KEY, n INTEGER NOT NULL)");
	}

	/** POST ?tool=<name> adds one; GET answers {"made": N}, the sum over the tools. */
	async fetch(request: Request): Promise<Response> {
		if (request.method === "POST") {
			this.sql.exec(
				"INSERT INTO calls (tool, n) VALUES (?, 1) ON CONFLICT(tool) DO UPDATE SET n = n + 1",
				new URL(request.url).searchParams.get("tool"),
			);
			return new Response(null, { status: 204 });
		}
		const [row] = this.sql.exec("SELECT COALESCE(SUM(n), 0) AS made FROM calls");
		return Response.json({ made: row?.made });
	}
}

export interface CounterNamespace {
	idFromName(name: string): unknown;
	get(id: any): { fetch(url: string, init?: RequestInit): Promise<Response> };
}

const stub = (namespace: CounterNamespace) => namespace.get(namespace.idFromName("calls"));

export async function addCall(namespace: CounterNamespace, tool: string): Promise<void> {
	try {
		await stub(namespace).fetch(`https://counter/?tool=${encodeURIComponent(tool)}`, { method: "POST" });
	} catch (error) {
		console.error(error);
	}
}

/** The total, or undefined when it cannot be read: a failure must not look like zero calls. */
export async function totalCalls(namespace: CounterNamespace): Promise<number | undefined> {
	try {
		const response = await stub(namespace).fetch("https://counter/");
		const { made } = (await response.json()) as { made?: unknown };
		return typeof made === "number" ? made : undefined;
	} catch (error) {
		console.error(error);
		return undefined;
	}
}
