--
-- PostgreSQL database dump
--

\restrict sZ7lfFBrfp7ftYGzwyjA3WCbVfLrHxJW0ZO5nm7OqyhZRBzzL0gMCRbPwHkf13m

-- Dumped from database version 16.16 (Postgres.app)
-- Dumped by pg_dump version 16.16 (Postgres.app)

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: EducationMilestone; Type: TABLE; Schema: public; Owner: floodywaves
--

CREATE TABLE public."EducationMilestone" (
    id text NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL,
    "periodId" text NOT NULL,
    name text NOT NULL,
    description text,
    "startWeek" integer NOT NULL,
    "endWeek" integer NOT NULL
);


ALTER TABLE public."EducationMilestone" OWNER TO floodywaves;

--
-- Name: EducationPeriod; Type: TABLE; Schema: public; Owner: floodywaves
--

CREATE TABLE public."EducationPeriod" (
    id text NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL,
    name text NOT NULL,
    "shortName" text NOT NULL,
    kind public."EducationPeriodKind" NOT NULL,
    "startDate" timestamp(3) without time zone NOT NULL,
    "weekCount" integer NOT NULL,
    "termId" text
);


ALTER TABLE public."EducationPeriod" OWNER TO floodywaves;

--
-- Name: EducationTask; Type: TABLE; Schema: public; Owner: floodywaves
--

CREATE TABLE public."EducationTask" (
    id text NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL,
    title text NOT NULL,
    description text,
    "periodId" text NOT NULL,
    "milestoneId" text,
    week integer NOT NULL,
    weekday integer NOT NULL,
    status public."EducationTaskStatus" DEFAULT 'Backlog'::public."EducationTaskStatus" NOT NULL,
    "position" double precision DEFAULT 0 NOT NULL,
    "completedAt" timestamp(3) without time zone,
    "createdById" text NOT NULL,
    "assigneeIds" text[] DEFAULT ARRAY[]::text[] NOT NULL
);


ALTER TABLE public."EducationTask" OWNER TO floodywaves;

--
-- Name: EducationTaskboardSettings; Type: TABLE; Schema: public; Owner: floodywaves
--

CREATE TABLE public."EducationTaskboardSettings" (
    id text DEFAULT 'default'::text NOT NULL,
    "termWeeks" integer DEFAULT 10 NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


ALTER TABLE public."EducationTaskboardSettings" OWNER TO floodywaves;

--
-- Data for Name: EducationMilestone; Type: TABLE DATA; Schema: public; Owner: floodywaves
--

COPY public."EducationMilestone" (id, "createdAt", "updatedAt", "periodId", name, description, "startWeek", "endWeek") FROM stdin;
mock_ms_inst	2026-11-04 16:11:11.861	2026-11-04 16:11:11.861	cmw2l58k40001uev2jxb5scfx	Instructor onboarding and applications	Recruit, review and onboard instructors for the term.	1	5
mock_ms_work	2026-11-04 16:11:11.861	2026-11-04 16:11:11.861	cmw2l58k40001uev2jxb5scfx	Workshop series	Plan, promote and run the term workshops.	2	9
mock_ms_mini	2026-11-04 16:11:11.861	2026-11-04 16:11:11.861	cmw2l58k40001uev2jxb5scfx	Full-stack miniseries	Keep the miniseries on track and report progress.	3	10
mock_ms_plan	2026-11-04 16:11:11.861	2026-11-04 16:11:11.861	cmw2l58k40001uev2jxb5scfx	Fall planning	Set up next term's initiatives and calendar.	7	12
mock_ms_wrap	2026-11-04 16:11:11.861	2026-11-04 16:11:11.861	cmw2l58k40001uev2jxb5scfx	Term wrap-up	Close out the term and archive materials.	11	14
\.


--
-- Data for Name: EducationPeriod; Type: TABLE DATA; Schema: public; Owner: floodywaves
--

COPY public."EducationPeriod" (id, "createdAt", "updatedAt", name, "shortName", kind, "startDate", "weekCount", "termId") FROM stdin;
cmw2l58k40002uev2juezi0vz	2026-11-04 20:44:53.524	2026-11-04 20:44:53.524	Fall 2026	26F	Term	2027-04-11 00:00:00	11	cmvyrmvcs0005xgv2n951tyqa
cmw2l58k40003uev2a0to3ory	2026-11-04 20:44:53.524	2026-11-04 20:44:53.524	Summer 2026	26X	Term	2027-01-10 00:00:00	11	cmvyrmvcq0004xgv28gvuxqss
cmw2l58k40001uev2jxb5scfx	2026-11-04 20:44:53.524	2026-11-04 21:03:03.319	Spring 2026	26S	Term	2026-09-27 00:00:00	14	cmvyrmvcn0003xgv2606thl4k
\.


--
-- Data for Name: EducationTask; Type: TABLE DATA; Schema: public; Owner: floodywaves
--

COPY public."EducationTask" (id, "createdAt", "updatedAt", title, description, "periodId", "milestoneId", week, weekday, status, "position", "completedAt", "createdById", "assigneeIds") FROM stdin;
cmw2l5sjd0004uev2pci5ltgg	2026-11-04 20:45:19.417	2026-11-04 20:45:19.417	Draft week 6 syllabus	\N	cmw2l58k40001uev2jxb5scfx	\N	6	5	Backlog	1	\N	cmvyrmvc90000xgv2trwcljad	{}
mock_t_3	2026-11-04 16:11:11.861	2026-11-04 16:11:11.861	Schedule instructor interviews	\N	cmw2l58k40001uev2jxb5scfx	mock_ms_inst	3	4	Backlog	103	\N	cmvyrmvc90000xgv2trwcljad	{}
mock_t_9	2026-11-04 16:11:11.861	2026-11-04 16:11:11.861	Send workshop reminder emails	\N	cmw2l58k40001uev2jxb5scfx	mock_ms_work	6	1	Backlog	109	\N	cmvyrmvc90000xgv2trwcljad	{}
mock_t_4	2026-11-04 16:11:11.861	2026-11-04 16:11:11.861	Release instructor decisions	\N	cmw2l58k40001uev2jxb5scfx	mock_ms_inst	4	5	Backlog	104	\N	cmvyrmvc90000xgv2trwcljad	{cmvyrmvc90000xgv2trwcljad}
mock_t_13	2026-11-04 16:11:11.861	2026-11-04 16:11:11.861	Midterm pulse survey	\N	cmw2l58k40001uev2jxb5scfx	mock_ms_mini	7	2	Backlog	113	\N	cmvyrmvc90000xgv2trwcljad	{}
mock_t_18	2026-11-04 16:11:11.861	2026-11-04 16:11:11.861	Confirm fall instructor availability	\N	cmw2l58k40001uev2jxb5scfx	mock_ms_plan	12	4	Backlog	118	\N	cmvyrmvc90000xgv2trwcljad	{}
mock_t_21	2026-11-04 16:11:11.861	2026-11-04 16:11:11.861	Write the term report	\N	cmw2l58k40001uev2jxb5scfx	mock_ms_wrap	14	5	Backlog	121	\N	cmvyrmvc90000xgv2trwcljad	{}
mock_t_23	2026-11-04 16:11:11.861	2026-11-04 16:11:11.861	Update the Education hub copy	\N	cmw2l58k40001uev2jxb5scfx	\N	5	5	Backlog	123	\N	cmvyrmvc90000xgv2trwcljad	{}
mock_t_8	2026-11-04 16:11:11.861	2026-11-04 23:12:34.438	Book rooms and set up sign-up forms	\N	cmw2l58k40001uev2jxb5scfx	mock_ms_work	4	4	Backlog	108	\N	cmvyrmvc90000xgv2trwcljad	{}
mock_t_17	2026-11-04 16:11:11.861	2026-11-05 03:59:38.152	Draft the fall course catalog	\N	cmw2l58k40001uev2jxb5scfx	mock_ms_plan	12	3	Todo	117	\N	cmvyrmvc90000xgv2trwcljad	{cmvyrmvc90000xgv2trwcljad}
mock_w6_t1	2026-11-04 16:49:18.881	2026-11-05 03:35:34.217	Something Somethign	Test	cmw2l58k40001uev2jxb5scfx	mock_ms_work	6	5	Doing	8	\N	cmvyrmvc90000xgv2trwcljad	{}
mock_t_5	2026-11-04 16:11:11.861	2026-11-04 16:11:11.861	Onboard new instructors	Walk through tools, schedule and expectations.	cmw2l58k40001uev2jxb5scfx	mock_ms_inst	5	2	Backlog	105	\N	cmvyrmvc90000xgv2trwcljad	{cmvyrmvc90000xgv2trwcljad}
mock_t_10	2026-11-04 16:11:11.861	2026-11-04 16:11:11.861	Collect workshop feedback	Short survey after each session.	cmw2l58k40001uev2jxb5scfx	mock_ms_work	9	5	Backlog	110	\N	cmvyrmvc90000xgv2trwcljad	{cmvyrmviw002dxgv2m595kz8i}
mock_t_11	2026-11-04 16:11:11.861	2026-11-04 16:11:11.861	Check in with miniseries instructors	\N	cmw2l58k40001uev2jxb5scfx	mock_ms_mini	3	3	Backlog	111	\N	cmvyrmvc90000xgv2trwcljad	{cmvyrmvc90000xgv2trwcljad}
mock_t_12	2026-11-04 16:11:11.861	2026-11-04 16:11:11.861	Updates on full-stack miniseries	Attendance, pace, and any blockers.	cmw2l58k40001uev2jxb5scfx	mock_ms_mini	6	3	Backlog	112	\N	cmvyrmvc90000xgv2trwcljad	{cmvyrmvc90000xgv2trwcljad}
mock_t_19	2026-11-04 16:11:11.861	2026-11-04 16:11:11.861	Wrap up with archival of term content	\N	cmw2l58k40001uev2jxb5scfx	mock_ms_wrap	11	2	Backlog	119	\N	cmvyrmvc90000xgv2trwcljad	{cmvyrmvc90000xgv2trwcljad}
mock_t_20	2026-11-04 16:11:11.861	2026-11-04 16:11:11.861	Issue certificates	Generate and send completion certificates.	cmw2l58k40001uev2jxb5scfx	mock_ms_wrap	13	3	Backlog	120	\N	cmvyrmvc90000xgv2trwcljad	{cmvyrmviw002dxgv2m595kz8i}
mock_t_22	2026-11-04 16:11:11.861	2026-11-04 16:11:11.861	Check in on summer scholars initiative	\N	cmw2l58k40001uev2jxb5scfx	\N	3	2	Backlog	122	\N	cmvyrmvc90000xgv2trwcljad	{cmvyrmvc90000xgv2trwcljad}
mock_t_24	2026-11-04 16:11:11.861	2026-11-04 16:11:11.861	Review budget for next term	\N	cmw2l58k40001uev2jxb5scfx	\N	8	4	Backlog	124	\N	cmvyrmvc90000xgv2trwcljad	{cmvyrmviw002dxgv2m595kz8i}
mock_w6_d1	2026-11-04 16:49:18.881	2026-11-04 16:49:18.881	Confirm room bookings	\N	cmw2l58k40001uev2jxb5scfx	mock_ms_work	6	1	Done	1	2026-10-29 16:49:18.881	cmvyrmvc90000xgv2trwcljad	{cmvyrmvc90000xgv2trwcljad}
mock_w6_d2	2026-11-04 16:49:18.881	2026-11-04 16:49:18.881	Send miniseries recap	\N	cmw2l58k40001uev2jxb5scfx	mock_ms_mini	6	2	Done	2	2026-10-30 16:49:18.881	cmvyrmvc90000xgv2trwcljad	{cmvyrmviw002dxgv2m595kz8i}
mock_w6_d3	2026-11-04 16:49:18.881	2026-11-04 16:49:18.881	Post decisions to portal	\N	cmw2l58k40001uev2jxb5scfx	mock_ms_inst	6	2	Done	3	2026-10-31 16:49:18.881	cmvyrmvc90000xgv2trwcljad	{cmvyrmvc90000xgv2trwcljad}
mock_w6_d4	2026-11-04 16:49:18.881	2026-11-04 16:49:18.881	Update the CE tracker	\N	cmw2l58k40001uev2jxb5scfx	\N	6	3	Done	4	2026-11-01 16:49:18.881	cmvyrmvc90000xgv2trwcljad	{cmvyrmvc90000xgv2trwcljad}
mock_w6_d5	2026-11-04 16:49:18.881	2026-11-04 16:49:18.881	Reply to partner inquiries	\N	cmw2l58k40001uev2jxb5scfx	\N	6	3	Done	5	2026-11-02 16:49:18.881	cmvyrmvc90000xgv2trwcljad	{cmvyrmviw002dxgv2m595kz8i}
mock_w6_d6	2026-11-04 16:49:18.881	2026-11-04 16:49:18.881	Order workshop supplies	\N	cmw2l58k40001uev2jxb5scfx	mock_ms_work	6	4	Done	6	2026-11-03 16:49:18.881	cmvyrmvc90000xgv2trwcljad	{cmvyrmvc90000xgv2trwcljad}
mock_w6_d7	2026-11-04 16:49:18.881	2026-11-04 16:49:18.881	Archive last term slides	\N	cmw2l58k40001uev2jxb5scfx	mock_ms_wrap	6	4	Done	7	2026-11-04 16:49:18.881	cmvyrmvc90000xgv2trwcljad	{cmvyrmvc90000xgv2trwcljad}
mock_w6_p1	2026-11-04 16:49:18.881	2026-11-04 16:49:18.881	Prep miniseries midpoint review	\N	cmw2l58k40001uev2jxb5scfx	mock_ms_mini	6	4	Doing	10	\N	cmvyrmvc90000xgv2trwcljad	{cmvyrmvc90000xgv2trwcljad}
mock_w3_r1	2026-11-04 16:49:18.881	2026-11-04 16:49:18.881	Follow up with summer scholars	\N	cmw2l58k40001uev2jxb5scfx	\N	5	3	Todo	11	\N	cmvyrmvc90000xgv2trwcljad	{cmvyrmvc90000xgv2trwcljad}
mock_w4_r2	2026-11-04 16:49:18.881	2026-11-04 16:49:18.881	Finalize onboarding checklist	\N	cmw2l58k40001uev2jxb5scfx	mock_ms_inst	5	4	Doing	12	\N	cmvyrmvc90000xgv2trwcljad	{cmvyrmviw002dxgv2m595kz8i}
mock_w6_t2	2026-11-04 16:49:18.881	2026-11-04 21:53:05.076	Collect instructor bios	\N	cmw2l58k40001uev2jxb5scfx	mock_ms_inst	6	5	Doing	9	\N	cmvyrmvc90000xgv2trwcljad	{cmvyrmviw002dxgv2m595kz8i}
mock_t_1	2026-11-04 16:11:11.861	2026-11-04 21:54:16.735	Post the instructor application	\N	cmw2l58k40001uev2jxb5scfx	mock_ms_inst	6	1	Todo	101	\N	cmvyrmvc90000xgv2trwcljad	{cmvyrmvc90000xgv2trwcljad}
mock_t_7	2026-11-04 16:11:11.861	2026-11-04 22:42:15.315	Conduct outreach for workshops	Post in newsletters and relevant student groups.	cmw2l58k40001uev2jxb5scfx	mock_ms_work	4	3	Doing	107	\N	cmvyrmvc90000xgv2trwcljad	{cmvyrmviw002dxgv2m595kz8i}
mock_t_15	2026-11-04 16:11:11.861	2026-11-04 23:03:56.176	Plan out educational initiatives for the term	\N	cmw2l58k40001uev2jxb5scfx	mock_ms_plan	7	1	Todo	115	\N	cmvyrmvc90000xgv2trwcljad	{cmvyrmvc90000xgv2trwcljad}
mock_t_14	2026-11-04 16:11:11.861	2026-11-29 22:10:06.76	Share miniseries showcase plan	\N	cmw2l58k40001uev2jxb5scfx	mock_ms_mini	10	4	Doing	114	\N	cmvyrmvc90000xgv2trwcljad	{cmvyrmviw002dxgv2m595kz8i}
mock_t_2	2026-11-04 16:11:11.861	2026-11-29 22:10:07.735	Review instructor applications	Score each application with the rubric and flag follow-ups.	cmw2l58k40001uev2jxb5scfx	mock_ms_inst	10	3	Doing	102	\N	cmvyrmvc90000xgv2trwcljad	{cmvyrmviw002dxgv2m595kz8i}
cmw2ztux300046zv24b1xuq4a	2026-11-05 03:35:56.871	2026-11-05 03:35:56.871	Something	Something	cmw2l58k40001uev2jxb5scfx	mock_ms_plan	6	4	Todo	125	\N	cmvyrmvc90000xgv2trwcljad	{cmvyrmvc90000xgv2trwcljad}
mock_t_16	2026-11-04 16:11:11.861	2026-11-29 21:54:01.191	Start planning fall term initiatives	\N	cmw2l58k40001uev2jxb5scfx	mock_ms_plan	8	2	Todo	116	\N	cmvyrmvc90000xgv2trwcljad	{cmvyrmvc90000xgv2trwcljad,cmvyrmviw002dxgv2m595kz8i}
\.


--
-- Data for Name: EducationTaskboardSettings; Type: TABLE DATA; Schema: public; Owner: floodywaves
--

COPY public."EducationTaskboardSettings" (id, "termWeeks", "updatedAt") FROM stdin;
default	10	2026-11-04 23:01:49.582
\.


--
-- Name: EducationMilestone EducationMilestone_pkey; Type: CONSTRAINT; Schema: public; Owner: floodywaves
--

ALTER TABLE ONLY public."EducationMilestone"
    ADD CONSTRAINT "EducationMilestone_pkey" PRIMARY KEY (id);


--
-- Name: EducationPeriod EducationPeriod_pkey; Type: CONSTRAINT; Schema: public; Owner: floodywaves
--

ALTER TABLE ONLY public."EducationPeriod"
    ADD CONSTRAINT "EducationPeriod_pkey" PRIMARY KEY (id);


--
-- Name: EducationTask EducationTask_pkey; Type: CONSTRAINT; Schema: public; Owner: floodywaves
--

ALTER TABLE ONLY public."EducationTask"
    ADD CONSTRAINT "EducationTask_pkey" PRIMARY KEY (id);


--
-- Name: EducationTaskboardSettings EducationTaskboardSettings_pkey; Type: CONSTRAINT; Schema: public; Owner: floodywaves
--

ALTER TABLE ONLY public."EducationTaskboardSettings"
    ADD CONSTRAINT "EducationTaskboardSettings_pkey" PRIMARY KEY (id);


--
-- Name: EducationMilestone_periodId_idx; Type: INDEX; Schema: public; Owner: floodywaves
--

CREATE INDEX "EducationMilestone_periodId_idx" ON public."EducationMilestone" USING btree ("periodId");


--
-- Name: EducationPeriod_startDate_idx; Type: INDEX; Schema: public; Owner: floodywaves
--

CREATE INDEX "EducationPeriod_startDate_idx" ON public."EducationPeriod" USING btree ("startDate");


--
-- Name: EducationPeriod_termId_key; Type: INDEX; Schema: public; Owner: floodywaves
--

CREATE UNIQUE INDEX "EducationPeriod_termId_key" ON public."EducationPeriod" USING btree ("termId");


--
-- Name: EducationTask_milestoneId_idx; Type: INDEX; Schema: public; Owner: floodywaves
--

CREATE INDEX "EducationTask_milestoneId_idx" ON public."EducationTask" USING btree ("milestoneId");


--
-- Name: EducationTask_periodId_week_idx; Type: INDEX; Schema: public; Owner: floodywaves
--

CREATE INDEX "EducationTask_periodId_week_idx" ON public."EducationTask" USING btree ("periodId", week);


--
-- Name: EducationMilestone EducationMilestone_periodId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: floodywaves
--

ALTER TABLE ONLY public."EducationMilestone"
    ADD CONSTRAINT "EducationMilestone_periodId_fkey" FOREIGN KEY ("periodId") REFERENCES public."EducationPeriod"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: EducationPeriod EducationPeriod_termId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: floodywaves
--

ALTER TABLE ONLY public."EducationPeriod"
    ADD CONSTRAINT "EducationPeriod_termId_fkey" FOREIGN KEY ("termId") REFERENCES public."Term"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: EducationTask EducationTask_createdById_fkey; Type: FK CONSTRAINT; Schema: public; Owner: floodywaves
--

ALTER TABLE ONLY public."EducationTask"
    ADD CONSTRAINT "EducationTask_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: EducationTask EducationTask_milestoneId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: floodywaves
--

ALTER TABLE ONLY public."EducationTask"
    ADD CONSTRAINT "EducationTask_milestoneId_fkey" FOREIGN KEY ("milestoneId") REFERENCES public."EducationMilestone"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: EducationTask EducationTask_periodId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: floodywaves
--

ALTER TABLE ONLY public."EducationTask"
    ADD CONSTRAINT "EducationTask_periodId_fkey" FOREIGN KEY ("periodId") REFERENCES public."EducationPeriod"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- PostgreSQL database dump complete
--

\unrestrict sZ7lfFBrfp7ftYGzwyjA3WCbVfLrHxJW0ZO5nm7OqyhZRBzzL0gMCRbPwHkf13m

