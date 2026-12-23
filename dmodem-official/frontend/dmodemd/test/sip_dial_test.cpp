/*
 * SPDX-License-Identifier: AGPL-3.0-only
 * Copyright (C) 2026 D-Modem Authors
 *
 *    sip_dial_test.cpp - the SIP user dmodemd calls for a dial string
 *                        (sip::dial_user()), the caller of a call that
 *                        rings (sip::caller_of())
 *
 */

#include <gtest/gtest.h>

#include "sip.h"

/* a number as dialled: its digits (and DTMF's * # A-D, and +) only,
   the modifiers and the formatting gone */
TEST(DialUser, Numbers)
{
	EXPECT_EQ(sip::dial_user("5551000"), "5551000");
	EXPECT_EQ(sip::dial_user("T5551000"), "5551000");
	EXPECT_EQ(sip::dial_user("P5551000"), "5551000");
	EXPECT_EQ(sip::dial_user("t555-1000"), "5551000");
	EXPECT_EQ(sip::dial_user("(303) 494-4774"), "3034944774");
	EXPECT_EQ(sip::dial_user("9,W5551000"), "95551000");
	EXPECT_EQ(sip::dial_user("T9,,T555.1000;"), "95551000");
	EXPECT_EQ(sip::dial_user("+15551000"), "+15551000");
	EXPECT_EQ(sip::dial_user("*67#123"), "*67#123");
	EXPECT_EQ(sip::dial_user("1234A"), "1234A");
	EXPECT_EQ(sip::dial_user(""), "");
	EXPECT_EQ(sip::dial_user(nullptr), "");
}

/* anything but a number is a user's name, as it is */
TEST(DialUser, Names)
{
	EXPECT_EQ(sip::dial_user("alice"), "alice");
	EXPECT_EQ(sip::dial_user("Tom"), "Tom");
	EXPECT_EQ(sip::dial_user("john.doe"), "john.doe");
	EXPECT_EQ(sip::dial_user("bbs-1"), "bbs-1");
}

/* V.250's comma after a telephone number: the head is the SIP user the
   call is dialled to (dial_uri()), the rest the DTMF digits to send
   after it answers, with the pause before each: 2 s a comma */
TEST(DialSplit, Commas)
{
	std::string head;
	std::vector<sip::DialDtmf> after;

	/* the reported case: 07623453409, seven commas (14 s), then 0 */
	ASSERT_TRUE(sip::dial_split("07623453409,,,,,,,0", head, after));
	EXPECT_EQ(head, "07623453409");
	ASSERT_EQ(after.size(), 1u);
	EXPECT_EQ(after[0].digit, '0');
	EXPECT_EQ(after[0].pause_ms, 14000u);
	EXPECT_FALSE(after[0].early_media);
	EXPECT_EQ(sip::dial_uri(head.c_str(), "pbx.example"),
		  "sip:07623453409@pbx.example");

	/* two digits with no comma between them: no pause for the 5 */
	ASSERT_TRUE(sip::dial_split("123,45", head, after));
	EXPECT_EQ(head, "123");
	ASSERT_EQ(after.size(), 2u);
	EXPECT_EQ(after[0].digit, '4');
	EXPECT_EQ(after[0].pause_ms, 2000u);
	EXPECT_EQ(after[1].digit, '5');
	EXPECT_EQ(after[1].pause_ms, 0u);

	/* the modifiers and formatting gone; * # A-D after a comma too */
	ASSERT_TRUE(sip::dial_split("T9,,T555.1000;,7*#a", head, after));
	EXPECT_EQ(head, "T9");
	EXPECT_EQ(sip::dial_uri(head.c_str(), "pbx.example"),
		  "sip:9@pbx.example");
	ASSERT_EQ(after.size(), 11u);
	EXPECT_EQ(after[0].digit, '5');
	EXPECT_EQ(after[0].pause_ms, 4000u);
	EXPECT_EQ(after[1].pause_ms, 0u);
	EXPECT_EQ(after[10].pause_ms, 0u);
	EXPECT_EQ(after[7].digit, '7');
	EXPECT_EQ(after[7].pause_ms, 2000u);
	EXPECT_EQ(after[8].digit, '*');
	EXPECT_EQ(after[9].digit, '#');
	EXPECT_EQ(after[10].digit, 'A');

	/* a comma with no digit after it is nothing to send */
	ASSERT_TRUE(sip::dial_split("123,,", head, after));
	EXPECT_EQ(head, "123");
	EXPECT_TRUE(after.empty());

	/* no comma, a URI, a name: dialled as before */
	EXPECT_FALSE(sip::dial_split("5551000", head, after));
	EXPECT_EQ(head, "5551000");
	EXPECT_TRUE(after.empty());
	EXPECT_FALSE(sip::dial_split("sip:alice@example.com,0", head, after));
	EXPECT_FALSE(sip::dial_split("alice,bob", head, after));
	EXPECT_EQ(head, "alice,bob");
	EXPECT_TRUE(after.empty());
	EXPECT_FALSE(sip::dial_split(nullptr, head, after));
	EXPECT_EQ(head, "");
}

/* a hyphen after the number: the DTMF after it waits for the 183
   early media (the first pause from there), 2 s a hyphen; a comma
   still counts from the answer (after it is up) */
TEST(DialSplit, EarlyMedia)
{
	std::string head;
	std::vector<sip::DialDtmf> after;

	/* the reported case: 07623453409-0, early media + 2 s, then 0 */
	ASSERT_TRUE(sip::dial_split("07623453409-0", head, after));
	EXPECT_EQ(head, "07623453409");
	ASSERT_EQ(after.size(), 1u);
	EXPECT_EQ(after[0].digit, '0');
	EXPECT_EQ(after[0].pause_ms, 2000u);
	EXPECT_TRUE(after[0].early_media);
	EXPECT_EQ(sip::dial_uri(head.c_str(), "pbx.example"),
		  "sip:07623453409@pbx.example");

	/* the three-digit extension: the INVITE user stays the base number
	   and 7, 0, 3 go out as separate DTMF digits (never 07623453409703) */
	ASSERT_TRUE(sip::dial_split("07623453409-703", head, after));
	EXPECT_EQ(head, "07623453409");
	ASSERT_EQ(after.size(), 3u);
	EXPECT_EQ(after[0].digit, '7');
	EXPECT_EQ(after[1].digit, '0');
	EXPECT_EQ(after[2].digit, '3');
	EXPECT_EQ(after[0].pause_ms, 2000u);
	EXPECT_EQ(after[1].pause_ms, 0u);
	EXPECT_EQ(after[2].pause_ms, 0u);
	EXPECT_TRUE(after[0].early_media);
	EXPECT_TRUE(after[1].early_media);
	EXPECT_TRUE(after[2].early_media);
	EXPECT_EQ(sip::dial_uri(head.c_str(), "pbx.example"),
		  "sip:07623453409@pbx.example");

	/* two hyphens: 4 s from the early media; a comma after the digit
	   is 2 s more before the next */
	ASSERT_TRUE(sip::dial_split("07623453409--0,1", head, after));
	EXPECT_EQ(head, "07623453409");
	ASSERT_EQ(after.size(), 2u);
	EXPECT_EQ(after[0].pause_ms, 4000u);
	EXPECT_TRUE(after[0].early_media);
	EXPECT_EQ(after[1].digit, '1');
	EXPECT_EQ(after[1].pause_ms, 2000u);
	EXPECT_TRUE(after[1].early_media);

	/* the comma first: after the answer, as before */
	ASSERT_TRUE(sip::dial_split("123,45", head, after));
	ASSERT_EQ(after.size(), 2u);
	EXPECT_FALSE(after[0].early_media);
	EXPECT_FALSE(after[1].early_media);

	/* no pause character, a URI, a name: dialled as it is */
	EXPECT_FALSE(sip::dial_split("5551000", head, after));
	EXPECT_FALSE(sip::dial_split("sip:alice@example.com-0", head, after));
	EXPECT_FALSE(sip::dial_split("alice-0", head, after));
}

/* the digits as RFC 4733's events: 0-9 as themselves, * 10, # 11, A-D
   12-15 */
TEST(DialSplit, DtmfEvents)
{
	EXPECT_EQ(sip::dtmf_event('0'), 0);
	EXPECT_EQ(sip::dtmf_event('9'), 9);
	EXPECT_EQ(sip::dtmf_event('*'), 10);
	EXPECT_EQ(sip::dtmf_event('#'), 11);
	EXPECT_EQ(sip::dtmf_event('A'), 12);
	EXPECT_EQ(sip::dtmf_event('d'), 15);
	EXPECT_EQ(sip::dtmf_event('+'), -1);
	EXPECT_EQ(sip::dtmf_event(','), -1);
	EXPECT_EQ(sip::dtmf_event(' '), -1);
}

/* a dial string that is a SIP URI of its own: sip:, sips:, user@host;
   V.250's @ (digits after it) is not one */
TEST(DialUri, Uris)
{
	EXPECT_TRUE(sip::dial_is_uri("sip:alice@example.com"));
	EXPECT_TRUE(sip::dial_is_uri("SIP:alice@example.com"));
	EXPECT_TRUE(sip::dial_is_uri("sips:bbs@example.com:5061"));
	EXPECT_TRUE(sip::dial_is_uri("sip:192.0.2.7"));
	EXPECT_TRUE(sip::dial_is_uri("alice@example.com"));
	EXPECT_TRUE(sip::dial_is_uri("5551000@192.0.2.7"));
	EXPECT_TRUE(sip::dial_is_uri("5551000@[2001:db8::1]"));
	EXPECT_TRUE(sip::dial_is_uri("alice@example.com;"));
	EXPECT_FALSE(sip::dial_is_uri("5551000"));
	EXPECT_FALSE(sip::dial_is_uri("9@5551000"));
	EXPECT_FALSE(sip::dial_is_uri("alice"));
	EXPECT_FALSE(sip::dial_is_uri("@example.com"));
	EXPECT_FALSE(sip::dial_is_uri("alice@"));
	EXPECT_FALSE(sip::dial_is_uri(""));
	EXPECT_FALSE(sip::dial_is_uri(nullptr));
}

/* the URI dialled: the dial string's own, else at the account's domain;
   none for a number with no account (anonymous) */
TEST(DialUri, Built)
{
	EXPECT_EQ(sip::dial_uri("sip:alice@example.com", ""),
		  "sip:alice@example.com");
	EXPECT_EQ(sip::dial_uri(" sip:alice@example.com;", "pbx.example"),
		  "sip:alice@example.com");
	EXPECT_EQ(sip::dial_uri("bbs@192.0.2.7", ""), "sip:bbs@192.0.2.7");
	EXPECT_EQ(sip::dial_uri("T555-1000", "pbx.example"),
		  "sip:5551000@pbx.example");
	EXPECT_EQ(sip::dial_uri("alice", "pbx.example"),
		  "sip:alice@pbx.example");
	EXPECT_EQ(sip::dial_uri("5551000", ""), "");
	EXPECT_EQ(sip::dial_uri("", "pbx.example"), "");
}

/* the host that NAPTR and SRV find (RFC 3263): a name with no port */
TEST(ServiceHost, Rfc3263)
{
	bool srv = true;
	EXPECT_EQ(sip::service_host("sip:bbs@example.com", &srv),
		  "example.com");
	EXPECT_FALSE(srv);
	EXPECT_EQ(sip::service_host("sip:example.com"), "example.com");
	EXPECT_EQ(sip::service_host("sip:5551000@pbx.example.com;user=phone"),
		  "pbx.example.com");
	EXPECT_EQ(sip::service_host("sip:bbs@example.com;transport=tcp",
				    &srv), "example.com");
	EXPECT_TRUE(srv);
	EXPECT_EQ(sip::service_host("<sip:bbs@example.com>"), "example.com");
	EXPECT_EQ(sip::service_host("sip:bbs@example.com:5060"), "");
	EXPECT_EQ(sip::service_host("sip:bbs@192.0.2.7"), "");
	EXPECT_EQ(sip::service_host("sip:bbs@[2001:db8::1]"), "");
	EXPECT_EQ(sip::service_host("sip:bbs@example.com;maddr=192.0.2.7"),
		  "");
	EXPECT_EQ(sip::service_host("bbs@example.com"), "");
}

/* a caller's number (the URI's user part, a tel: URI's number, without
   parameters or escapes) and name (the display name without quotes) */
TEST(CallerOf, NumberAndName)
{
	sip::Caller c = sip::caller_of("sip:+15551234@example.com",
				       "\"Alice Smith\"", "");
	EXPECT_EQ(c.number, "+15551234");
	EXPECT_EQ(c.name, "Alice Smith");
	EXPECT_FALSE(c.number_withheld);
	EXPECT_FALSE(c.name_withheld);

	c = sip::caller_of("<sip:5551000;isub=1@gw.example.com;user=phone>",
			   "Bob", "");
	EXPECT_EQ(c.number, "5551000");
	EXPECT_EQ(c.name, "Bob");
	c = sip::caller_of("tel:+15551000;phone-context=example.com", "", "");
	EXPECT_EQ(c.number, "+15551000");
	EXPECT_EQ(c.name, "");
	c = sip::caller_of("sip:john%20doe@example.com",
			   "\"Say \\\"hi\\\"\tthere\"", "none");
	EXPECT_EQ(c.number, "johndoe");
	EXPECT_EQ(c.name, "Say \"hi\" there");
	c = sip::caller_of("sip:example.com", "", "");
	EXPECT_EQ(c.number, "");
	EXPECT_FALSE(c.number_withheld);
}

/* withheld: the Privacy header's id, user or header, an anonymous URI
   (RFC 3323), or an anonymous display name (the name alone) */
TEST(CallerOf, Withheld)
{
	sip::Caller c = sip::caller_of("sip:+15551234@example.com", "Alice",
				       "id");
	EXPECT_TRUE(c.number_withheld);
	EXPECT_TRUE(c.name_withheld);
	EXPECT_EQ(c.number, "");
	EXPECT_EQ(c.name, "");
	c = sip::caller_of("sip:anonymous@anonymous.invalid", "Anonymous", "");
	EXPECT_TRUE(c.number_withheld);
	EXPECT_TRUE(c.name_withheld);
	c = sip::caller_of("sip:x@anonymous.invalid", "", "");
	EXPECT_TRUE(c.number_withheld);
	c = sip::caller_of("sip:5551000@example.com", "Anonymous", "");
	EXPECT_FALSE(c.number_withheld);
	EXPECT_EQ(c.number, "5551000");
	EXPECT_TRUE(c.name_withheld);
	c = sip::caller_of("sip:5551000@example.com", "Bob", "header;critical");
	EXPECT_TRUE(c.number_withheld);
}
