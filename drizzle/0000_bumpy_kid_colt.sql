CREATE TABLE "analyses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"coin_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"price_at_analysis" double precision NOT NULL,
	"analysis" jsonb NOT NULL,
	"model_calls" jsonb NOT NULL,
	"stages" jsonb NOT NULL,
	"total_tokens" integer,
	"cost_usd" double precision
);
--> statement-breakpoint
CREATE TABLE "evaluations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"analysis_id" uuid NOT NULL,
	"evaluated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"price_at_evaluation" double precision NOT NULL,
	"price_change_pct" double precision NOT NULL,
	"direction_correct" boolean NOT NULL,
	"notes" text,
	CONSTRAINT "evaluations_analysis_id_unique" UNIQUE("analysis_id")
);
--> statement-breakpoint
ALTER TABLE "evaluations" ADD CONSTRAINT "evaluations_analysis_id_analyses_id_fk" FOREIGN KEY ("analysis_id") REFERENCES "public"."analyses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "analyses_coin_created_idx" ON "analyses" USING btree ("coin_id","created_at");