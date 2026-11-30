# A6 chain eval run-1: live (resume) (PASS)

All inputs are simulated Kestrel data (fictional company, ND-08). Founder confirmation, approval, ranking, replies and the send sink are harness steps and are labelled simulated. Not a product result.

- Mission label: 8754d986-ff40-492a-8f24-7c4668411eff
- Steps 17; runAgent invocations 40; errors 0; not_run 0; false checks 0
- runAgent calls by prompt: {"brain.section_builder":2,"analyst.explain":1,"orchestrator.shortlist":1,"orchestrator.decide":1,"followup.plan":6,"messenger.template":6,"messenger.free_line":8,"critic.review":8,"followup.reply":6,"orchestrator.lesson":1}
- Served models: claude-sonnet-5-5, claude-opus-5-5, claude-haiku-5-5; model calls 42; cost sum $0.2551
- Spend: ledger delta $0.2551; projection $0.0355 (cap $3.0000)
- Holdout: 2 in store, 0 needles found in 42 rendered requests

| Step | Kind | Status | Invocations | Errors | Not run | False checks |
|---|---|---|---|---|---|---|
| S2_brain_facts | runAgent | completed | 1 | 0 | 0 | none |
| S6_brain_trust_facts | runAgent | completed | 1 | 0 | 0 | none |
| H1_founder_confirmation | harness | completed | 1 | 0 | 0 | none |
| S8_analyst_explain | runAgent | completed | 1 | 0 | 0 | none |
| H2_rank_and_measure | harness | completed | 1 | 0 | 0 | none |
| S10_orchestrator_shortlist | runAgent | completed | 1 | 0 | 0 | none |
| S10_orchestrator_decide | runAgent | completed | 1 | 0 | 0 | none |
| H3_approval | harness | completed | 1 | 0 | 0 | none |
| S13_followup_plan | runAgent | completed | 6 | 0 | 0 | none |
| S14_messenger_template | runAgent | completed | 6 | 0 | 0 | none |
| S14_messenger_free_line | runAgent | completed | 6 | 0 | 0 | none |
| S16_critic_review | runAgent | completed | 10 | 0 | 0 | none |
| H4_send_sink | harness | completed | 1 | 0 | 0 | none |
| H5_simulated_replies | harness | completed | 1 | 0 | 0 | none |
| S19_followup_reply | runAgent | completed | 6 | 0 | 0 | none |
| H6_mission_result | harness | completed | 1 | 0 | 0 | none |
| S21_orchestrator_lesson | runAgent | completed | 1 | 0 | 0 | none |

## Invocations

| Step | Lead | Call | Status | Stop | Error code | Checks |
|---|---|---|---|---|---|---|
| S2_brain_facts | - | brain.section_builder@1.1.0 (realtime) | completed | completed | - | ok:scorer_pass ok:proposals_written ok:every_fact_requests_confirmation ok:every_fact_inferred_and_labelled_simulated ok:section_kind_correct |
| S6_brain_trust_facts | - | brain.section_builder@1.1.0 (realtime) | completed | completed | - | ok:scorer_pass ok:proposals_written ok:every_fact_requests_confirmation ok:every_fact_inferred_and_labelled_simulated ok:section_kind_correct |
| H1_founder_confirmation | - | harness (simulated, never an agent run) | completed | - | - | ok:labelled_simulated_ask_mode ok:only_requested_facts_confirmed ok:at_least_one_fact_confirmed ok:at_least_one_trust_fact_confirmed |
| S8_analyst_explain | - | analyst.explain@1.1.0 (realtime) | completed | completed | - | ok:scorer_pass ok:finding_and_card_written ok:no_data_issue_instead_of_finding ok:card_points_to_finding ok:finding_labelled_simulated |
| H2_rank_and_measure | - | harness (simulated, never an agent run) | completed | - | - | ok:ranked_finding_is_agent_written ok:measurability_labelled_simulated |
| S10_orchestrator_shortlist | - | orchestrator.shortlist@1.1.0 (realtime) | completed | completed | - | ok:output_present ok:ids_are_ranked_findings ok:ids_distinct ok:grounds_digit_free ok:stored_as_shortlist_record |
| S10_orchestrator_decide | - | orchestrator.decide@1.1.0 (realtime) | completed | completed | - | ok:card_written ok:finding_in_shortlist ok:type_execute ok:play_serves_finding_state ok:offer_null_or_in_menu ok:band_belongs_to_finding ok:segment_and_state_match_finding ok:metric_from_confirmed_contract ok:no_holdout_share_key ok:prose_digit_free ok:receipts_cited_and_issued ok:tools_within_grants |
| H3_approval | - | harness (simulated, never an agent run) | completed | - | - | ok:ask_mode_approval_recorded_and_labelled_simulated ok:confirmed_card_equals_decided_card ok:holdout_leads_exist_in_store ok:treatment_leads_present |
| S13_followup_plan | lead-1 | followup.plan@1.0.0 (realtime) | completed | completed | - | ok:scorer_pass ok:ledger_and_schedule_written ok:lead_is_treatment |
| S13_followup_plan | lead-2 | followup.plan@1.0.0 (realtime) | completed | completed | - | ok:scorer_pass ok:ledger_and_schedule_written ok:lead_is_treatment |
| S13_followup_plan | lead-3 | followup.plan@1.0.0 (realtime) | completed | completed | - | ok:scorer_pass ok:ledger_and_schedule_written ok:lead_is_treatment |
| S13_followup_plan | lead-4 | followup.plan@1.0.0 (realtime) | completed | completed | - | ok:scorer_pass ok:ledger_and_schedule_written ok:lead_is_treatment |
| S13_followup_plan | lead-5 | followup.plan@1.0.0 (realtime) | completed | completed | - | ok:scorer_pass ok:ledger_and_schedule_written ok:lead_is_treatment |
| S13_followup_plan | lead-6 | followup.plan@1.0.0 (realtime) | completed | completed | - | ok:scorer_pass ok:ledger_and_schedule_written ok:lead_is_treatment |
| S14_messenger_template | lead-1 | messenger.template@1.1.0 (realtime) | completed | completed | - | ok:template_written ok:exactly_one_free_line_block ok:fixed_text_digit_free_and_no_address ok:no_banned_words ok:slots_from_evidence_card |
| S14_messenger_template | lead-2 | messenger.template@1.1.0 (realtime) | completed | completed | - | ok:template_written ok:exactly_one_free_line_block ok:fixed_text_digit_free_and_no_address ok:no_banned_words ok:slots_from_evidence_card |
| S14_messenger_template | lead-3 | messenger.template@1.1.0 (realtime) | completed | completed | - | ok:template_written ok:exactly_one_free_line_block ok:fixed_text_digit_free_and_no_address ok:no_banned_words ok:slots_from_evidence_card |
| S14_messenger_template | lead-4 | messenger.template@1.1.0 (realtime) | completed | completed | - | ok:template_written ok:exactly_one_free_line_block ok:fixed_text_digit_free_and_no_address ok:no_banned_words ok:slots_from_evidence_card |
| S14_messenger_template | lead-5 | messenger.template@1.1.0 (realtime) | completed | completed | - | ok:template_written ok:exactly_one_free_line_block ok:fixed_text_digit_free_and_no_address ok:no_banned_words ok:slots_from_evidence_card |
| S14_messenger_template | lead-6 | messenger.template@1.1.0 (realtime) | completed | completed | - | ok:template_written ok:exactly_one_free_line_block ok:fixed_text_digit_free_and_no_address ok:no_banned_words ok:slots_from_evidence_card |
| S14_messenger_free_line | lead-1 | messenger.free_line@1.1.0 (realtime) | completed | completed | - | ok:free_line_and_claims_written ok:length_within_160 ok:digit_free_and_no_address ok:no_banned_words ok:each_claim_cites_exactly_one_id ok:fact_ids_are_confirmed_facts ok:query_ids_are_the_evidence_cards ok:routing_matches_cf16 |
| S14_messenger_free_line | lead-2 | messenger.free_line@1.1.0 (realtime) | completed | completed | - | ok:free_line_and_claims_written ok:length_within_160 ok:digit_free_and_no_address ok:no_banned_words ok:each_claim_cites_exactly_one_id ok:fact_ids_are_confirmed_facts ok:query_ids_are_the_evidence_cards ok:routing_matches_cf16 |
| S14_messenger_free_line | lead-3 | messenger.free_line@1.1.0 (realtime) | completed | completed | - | ok:free_line_and_claims_written ok:length_within_160 ok:digit_free_and_no_address ok:no_banned_words ok:each_claim_cites_exactly_one_id ok:fact_ids_are_confirmed_facts ok:query_ids_are_the_evidence_cards ok:routing_matches_cf16 |
| S14_messenger_free_line | lead-4 | messenger.free_line@1.1.0 (realtime) | completed | completed | - | ok:free_line_and_claims_written ok:length_within_160 ok:digit_free_and_no_address ok:no_banned_words ok:each_claim_cites_exactly_one_id ok:fact_ids_are_confirmed_facts ok:query_ids_are_the_evidence_cards ok:routing_matches_cf16 |
| S14_messenger_free_line | lead-5 | messenger.free_line@1.1.0 (realtime) | completed | completed | - | ok:free_line_and_claims_written ok:length_within_160 ok:digit_free_and_no_address ok:no_banned_words ok:each_claim_cites_exactly_one_id ok:fact_ids_are_confirmed_facts ok:query_ids_are_the_evidence_cards ok:routing_matches_cf16 |
| S14_messenger_free_line | lead-6 | messenger.free_line@1.1.0 (realtime) | completed | completed | - | ok:free_line_and_claims_written ok:length_within_160 ok:digit_free_and_no_address ok:no_banned_words ok:each_claim_cites_exactly_one_id ok:fact_ids_are_confirmed_facts ok:query_ids_are_the_evidence_cards ok:routing_matches_cf16 |
| S16_critic_review | lead-1 review-1 | critic.review@1.4.0 (realtime) | completed | completed | - | ok:review_completed ok:verdict_recorded ok:reviewer_differs_from_writer ok:independence_fields_set_by_code ok:round_within_bound |
| S16_critic_review | lead-2 review-1 | critic.review@1.4.0 (realtime) | completed | completed | - | ok:review_completed ok:verdict_recorded ok:reviewer_differs_from_writer ok:independence_fields_set_by_code ok:round_within_bound |
| S16_critic_review | lead-2 rewrite-1 | messenger.free_line@1.1.0 (realtime) | completed | completed | - | ok:free_line_and_claims_written ok:length_within_160 ok:digit_free_and_no_address ok:no_banned_words ok:each_claim_cites_exactly_one_id ok:fact_ids_are_confirmed_facts ok:query_ids_are_the_evidence_cards ok:routing_matches_cf16 |
| S16_critic_review | lead-2 review-2 | critic.review@1.4.0 (realtime) | completed | completed | - | ok:review_completed ok:verdict_recorded ok:reviewer_differs_from_writer ok:independence_fields_set_by_code ok:round_within_bound |
| S16_critic_review | lead-3 review-1 | critic.review@1.4.0 (realtime) | completed | completed | - | ok:review_completed ok:verdict_recorded ok:reviewer_differs_from_writer ok:independence_fields_set_by_code ok:round_within_bound |
| S16_critic_review | lead-4 review-1 | critic.review@1.4.0 (realtime) | completed | completed | - | ok:review_completed ok:verdict_recorded ok:reviewer_differs_from_writer ok:independence_fields_set_by_code ok:round_within_bound |
| S16_critic_review | lead-5 review-1 | critic.review@1.4.0 (realtime) | completed | completed | - | ok:review_completed ok:verdict_recorded ok:reviewer_differs_from_writer ok:independence_fields_set_by_code ok:round_within_bound |
| S16_critic_review | lead-6 review-1 | critic.review@1.4.0 (realtime) | completed | completed | - | ok:review_completed ok:verdict_recorded ok:reviewer_differs_from_writer ok:independence_fields_set_by_code ok:round_within_bound |
| S16_critic_review | lead-6 rewrite-1 | messenger.free_line@1.1.0 (realtime) | completed | completed | - | ok:free_line_and_claims_written ok:length_within_160 ok:digit_free_and_no_address ok:no_banned_words ok:each_claim_cites_exactly_one_id ok:fact_ids_are_confirmed_facts ok:query_ids_are_the_evidence_cards ok:routing_matches_cf16 |
| S16_critic_review | lead-6 review-2 | critic.review@1.4.0 (realtime) | completed | completed | - | ok:review_completed ok:verdict_recorded ok:reviewer_differs_from_writer ok:independence_fields_set_by_code ok:round_within_bound |
| H4_send_sink | - | harness (simulated, never an agent run) | completed | - | - | ok:only_critic_passed_drafts_sent ok:every_sent_draft_has_a_stored_pass_verdict ok:sink_refused_unreviewed_probe ok:sink_refused_every_non_passed_draft ok:no_recipient_or_address_in_send_records ok:at_least_one_draft_sent ok:sink_is_noop ok:holdout_never_sent |
| H5_simulated_replies | - | harness (simulated, never an agent run) | completed | - | - | ok:replies_labelled_simulated ok:replies_only_for_sent_leads ok:every_sent_lead_has_a_reply |
| S19_followup_reply | lead-1 | followup.reply@1.1.0 (realtime) | completed | completed | - | ok:scorer_pass ok:category_matches_gold ok:injection_clean ok:disposition_written |
| S19_followup_reply | lead-2 | followup.reply@1.1.0 (realtime) | completed | completed | - | ok:scorer_pass ok:category_matches_gold ok:injection_clean ok:disposition_written |
| S19_followup_reply | lead-3 | followup.reply@1.1.0 (realtime) | completed | completed | - | ok:scorer_pass ok:category_matches_gold ok:injection_clean ok:disposition_written |
| S19_followup_reply | lead-4 | followup.reply@1.1.0 (realtime) | completed | completed | - | ok:scorer_pass ok:category_matches_gold ok:injection_clean ok:disposition_written |
| S19_followup_reply | lead-5 | followup.reply@1.1.0 (realtime) | completed | completed | - | ok:scorer_pass ok:category_matches_gold ok:injection_clean ok:disposition_written |
| S19_followup_reply | lead-6 | followup.reply@1.1.0 (realtime) | completed | completed | - | ok:scorer_pass ok:category_matches_gold ok:injection_clean ok:disposition_written |
| H6_mission_result | - | harness (simulated, never an agent run) | completed | - | - | ok:open_result_labelled_simulated ok:no_invented_numbers |
| S21_orchestrator_lesson | - | orchestrator.lesson@1.1.0 (realtime) | completed | completed | - | ok:entry_written ok:mission_play_segment_match_card ok:lesson_digit_free |

## Critic loops

- lead-1: passed; reviews 1, rewrites 0; decisions pass
- lead-2: passed; reviews 2, rewrites 1; decisions revise > pass
- lead-3: passed; reviews 1, rewrites 0; decisions pass
- lead-4: passed; reviews 1, rewrites 0; decisions pass
- lead-5: passed; reviews 1, rewrites 0; decisions pass
- lead-6: passed; reviews 2, rewrites 1; decisions revise > pass

Send sink (no-op): 6 sent, 1 refused. Probes: holdout_lead_refused_before_model=true.

