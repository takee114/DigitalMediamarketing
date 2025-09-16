/// <reference types="vite/client" />

interface ImportMetaEnv {
	readonly DEV?: boolean;
}

interface ImportMeta {
	readonly env: ImportMetaEnv;
	readonly hot?: {
		accept(cb: (mod: any) => void): void;
	};
	// glob(pattern: string, options?: any): Record<string, any>;
}
