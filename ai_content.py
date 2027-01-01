# -*- coding: utf-8 -*-
"""Category- and language-aware AI content for every page.

  * card_content()   - headline + caption + hashtags for a text card, written for the page's category
  * media_caption()  - caption + 3-4 hashtags written from YOUR picture / video (cover frame)
  * image_idea()     - a unique picture idea (prompt + caption + hashtags) for an AI-designed picture
  * generate_image() - makes the picture: Gemini image model -> Pollinations (free, no key) -> None
  * tag_line()       - combines AI hashtags with your fixed hashtags (hashtagMode auto / fixed / both)

Everything here is best effort: any failure returns None and the runner falls back to something simpler,
so a post is never lost because an AI service was down or out of free quota.
"""
from __future__ import annotations

import base64
import io
import json
import os
import random
import re
import urllib.parse
from datetime import date
from pathlib import Path

import requests
from PIL import Image, ImageOps

import ai_caption

# --------------------------------------------------------------------------------------
# categories & languages (the dashboard shows the same ids)
# --------------------------------------------------------------------------------------

CATEGORIES = {
    "blog": {"bn": "ডেইলি ব্লগ / লাইফস্টাইল", "desc": "a daily blog / lifestyle page: relatable everyday thoughts, small stories, useful life tips",
             "styles": ["cozy lifestyle photography, warm natural light", "flat-lay editorial photo with a notebook and coffee",
                        "soft watercolor illustration of everyday life", "bright minimal modern illustration"],
             "tags": ["#dailyblog", "#lifestyle", "#dailylife", "#inspiration"]},
    "organic_food": {"bn": "অর্গানিক ফুড", "desc": "an organic / natural food page: fresh farm produce, healthy eating, honey, nuts, oils, seasonal food",
                     "styles": ["fresh farm produce macro photography, rustic wooden table", "overhead food photography on linen, natural daylight",
                                "clean market-stall photography, vibrant colours", "hand-drawn botanical illustration style"],
                     "tags": ["#organicfood", "#healthyeating", "#freshfood", "#naturalliving"]},
    "cosmetics": {"bn": "মেয়েদের কসমেটিক্স", "desc": "a women's cosmetics and skincare page: makeup looks, skincare routine tips, beauty advice (no medical claims)",
                  "styles": ["luxury beauty product photography on marble, soft pastel light", "glossy makeup flat-lay with petals and soft shadows",
                             "elegant minimal skincare still life, pink and gold tones", "dreamy beauty editorial illustration"],
                  "tags": ["#makeup", "#skincare", "#beautytips", "#cosmetics"]},
    "shoes": {"bn": "জুতা / ফুটওয়্যার", "desc": "a shoes and footwear page: style, comfort, care tips, matching outfits",
              "styles": ["premium sneaker product photography, dramatic studio light", "street-style footwear photo on city pavement",
                         "clean catalogue shoe photography on a pastel background", "bold pop-art footwear illustration"],
              "tags": ["#shoes", "#footwear", "#shoelover", "#fashionstyle"]},
    "women_fashion": {"bn": "মেয়েদের ফ্যাশন", "desc": "a women's fashion page: outfits, colours, styling ideas, festivals",
                      "styles": ["high-fashion editorial photograph, soft daylight", "colourful flat-lay of a styled outfit",
                                 "elegant fashion illustration with watercolour texture", "street-style lookbook photograph"],
                      "tags": ["#fashion", "#ootd", "#womenfashion", "#style"]},
    "men_fashion": {"bn": "ছেলেদের ফ্যাশন", "desc": "a men's fashion and grooming page: outfits, accessories, grooming tips",
                    "styles": ["moody menswear editorial photograph", "minimal flat-lay of menswear and accessories",
                               "urban street-style photograph", "sleek graphic illustration"],
                    "tags": ["#menswear", "#mensfashion", "#grooming", "#style"]},
    "tech": {"bn": "টেক / গ্যাজেট", "desc": "a technology and gadgets page: tips, apps, phone and computer know-how, AI news explained simply",
             "styles": ["futuristic neon-lit technology render", "clean desk-setup photography with gadgets", "isometric 3D illustration of technology",
                        "minimal gradient tech poster art"],
             "tags": ["#technology", "#gadgets", "#techtips", "#innovation"]},
    "health": {"bn": "স্বাস্থ্য ও ফিটনেস", "desc": "a health and fitness page: healthy habits, exercise, sleep, hydration (general wellness only, no medical claims or cures)",
               "styles": ["bright outdoor fitness photography", "fresh smoothie and healthy ingredients photography",
                          "calm wellness illustration with soft gradients", "energetic sports photography"],
               "tags": ["#health", "#fitness", "#wellness", "#healthyhabits"]},
    "travel": {"bn": "ভ্রমণ", "desc": "a travel page: beautiful destinations, travel tips, local culture",
               "styles": ["breathtaking landscape photography at golden hour", "aerial drone-style travel photograph",
                          "vintage travel poster illustration", "cinematic street photography of a local market"],
               "tags": ["#travel", "#wanderlust", "#explore", "#traveltips"]},
    "education": {"bn": "শিক্ষা / ক্যারিয়ার", "desc": "an education and career page: study tips, learning, skills, exam and job advice",
                  "styles": ["bright study-desk photography", "colourful flat illustration of learning", "clean infographic-style poster art",
                             "warm classroom photography"],
                  "tags": ["#education", "#learning", "#studytips", "#career"]},
    "recipes": {"bn": "রান্না / রেসিপি", "desc": "a cooking and recipe page: simple recipes, kitchen tips, traditional dishes",
                "styles": ["mouth-watering overhead food photography", "steaming home-cooked dish close-up, warm light",
                           "rustic kitchen scene photography", "illustrated recipe card style art"],
                "tags": ["#recipe", "#cooking", "#homemade", "#foodlover"]},
    "motivation": {"bn": "মোটিভেশন / উক্তি", "desc": "a motivation and quotes page: positive thinking, discipline, success mindset",
                   "styles": ["majestic sunrise over mountains, cinematic", "silhouette of a person on a peak, dramatic sky",
                              "minimal abstract gradient art", "inspiring cityscape at dawn"],
                   "tags": ["#motivation", "#mindset", "#success", "#inspiration"]},
    "business": {"bn": "বিজনেস / মার্কেটিং", "desc": "a business and marketing page: small-business tips, entrepreneurship, sales and branding advice",
                 "styles": ["modern workspace photography", "clean vector illustration of growth and teamwork",
                            "minimal flat-lay of business tools", "bold gradient poster art"],
                 "tags": ["#business", "#entrepreneur", "#marketing", "#smallbusiness"]},
    "home": {"bn": "হোম ডেকোর / ঘর", "desc": "a home decor and household page: decorating ideas, organising, cleaning hacks, gardening",
             "styles": ["bright interior design photography", "cozy living room corner, warm light", "indoor plants and natural textures photography",
                        "soft illustrated home scene"],
             "tags": ["#homedecor", "#interior", "#homeideas", "#cozyhome"]},
    "kids": {"bn": "শিশু / প্যারেন্টিং", "desc": "a kids and parenting page: child-friendly activities, parenting tips, kids fashion and learning",
             "styles": ["bright cheerful kids illustration", "soft pastel nursery photography", "playful 3D cartoon scene",
                        "colourful paper-craft art"],
             "tags": ["#kids", "#parenting", "#family", "#childhood"]},
    "islamic": {"bn": "ইসলামিক", "desc": "an Islamic page: gentle reminders, duas, good manners, seasonal occasions (respectful, no controversial rulings)",
                "styles": ["serene mosque at sunset photography", "elegant calligraphy-free geometric Islamic pattern art",
                           "peaceful night sky with crescent moon", "soft watercolour landscape"],
                "tags": ["#islamic", "#reminder", "#faith", "#peace"]},
    "entertainment": {"bn": "মজা / বিনোদন", "desc": "a fun and entertainment page: light humour, relatable jokes, trivia, polls",
                      "styles": ["vibrant 3D cartoon scene", "colourful pop-art illustration", "playful sticker-style art",
                                 "bright comic-style artwork"],
                      "tags": ["#funny", "#fun", "#relatable", "#entertainment"]},
    "other": {"bn": "অন্য (নিজে লিখব)", "desc": "a page whose topic is described by the admin (see the page description)",
              "styles": ["professional high-quality photography", "clean modern illustration", "bold minimal poster art",
                         "soft cinematic scene"],
              "tags": ["#trending", "#daily", "#popular", "#new"]},
}

# ---- many more categories (style sets are shared to keep this list short) -------------------------------
_STYLE = {
    "product": ["premium product photography, soft studio light", "clean flat-lay on a pastel background", "lifestyle photo of the product in use, natural light", "bold minimal poster art"],
    "food": ["mouth-watering food photography, natural daylight", "overhead flat-lay on a rustic table", "close-up macro shot with steam and texture", "warm cafe-style photography"],
    "pet": ["adorable close-up pet photography, natural light, shallow depth of field", "playful candid animal photo outdoors", "cute soft watercolor illustration of the animal", "cozy home photo with the pet, warm tones"],
    "wild": ["National-Geographic style wildlife photography", "dramatic golden-hour wildlife shot", "macro nature photography, rich detail", "detailed natural-history illustration"],
    "movie": ["cinematic movie-poster style artwork with dramatic lighting (original, no real people or existing characters)", "moody film-still look with anamorphic light flares", "popcorn, tickets and cinema seats photography", "retro film-reel and clapperboard illustration"],
    "anime": ["original anime-style illustration (no existing characters)", "colourful cartoon scene, bold outlines", "soft pastel illustrated character art (original)", "dynamic comic-panel style artwork"],
    "game": ["neon-lit gaming setup photography", "stylised 3D game-world render (original)", "retro pixel-art scene", "dramatic controller and screen glow photo"],
    "sport": ["dynamic sports photography, motion blur", "stadium atmosphere at night", "bold graphic sports poster art", "close-up of sports equipment, dramatic light"],
    "music": ["concert stage lights photography", "vintage vinyl and headphones still life", "colourful abstract sound-wave art", "cozy acoustic instrument photography"],
    "nature": ["breathtaking landscape photography at golden hour", "misty forest morning, soft light", "macro flowers and dew drops", "peaceful watercolour landscape"],
    "art": ["colourful hand-crafted paper and craft photography", "bright flat-lay of art supplies", "textured painting close-up", "clean DIY tutorial style photo"],
    "vehicle": ["sleek vehicle photography at sunset", "detail shot of chrome and paint", "urban street scene with the vehicle", "clean showroom style render"],
    "people": ["warm lifestyle photograph of everyday life (no identifiable real person)", "soft illustration of a cozy everyday moment", "bright minimal modern illustration", "candid street-style scene"],
    "quote": ["minimal abstract gradient art", "calm sunrise over the sea", "soft textured paper background with plants", "dreamy night sky with stars"],
    "learn": ["bright study-desk photography", "colourful flat illustration of learning", "clean infographic-style poster art", "warm library photography"],
    "home": ["bright interior design photography", "cozy corner with warm light", "indoor plants and natural textures", "soft illustrated home scene"],
}
_MORE = [
    # id, bn label, description for the AI, style set, hashtags
    ("pets_dogs", "কুকুর", "a dogs page: dog breeds, training, care, funny and heart-warming dog moments", "pet", "#dogs #doglover #puppy #dogsofinstagram"),
    ("pets_cats", "বিড়াল", "a cats page: cat behaviour, care, funny and cute cat moments", "pet", "#cats #catlover #kitten #catsofinstagram"),
    ("pets_birds", "পাখি (পোষা/বন্য)", "a birds page: pet birds, wild birds, bird facts and care", "wild", "#birds #birdlover #birdwatching #nature"),
    ("pets_general", "পোষা প্রাণী (সব)", "a pets page covering dogs, cats, rabbits, birds and other pets: care, fun, facts", "pet", "#pets #petlover #animals #petcare"),
    ("wildlife", "বন্যপ্রাণী", "a wildlife page: wild animals, jungles, conservation, amazing animal facts", "wild", "#wildlife #animals #nature #wildlifephotography"),
    ("aquarium", "মাছ / অ্যাকুরিয়াম", "an aquarium and fish page: fish species, tank setup, care tips", "wild", "#aquarium #fishtank #fishkeeping #aquascape"),
    ("farm_animals", "গবাদিপশু / হাঁস-মুরগি", "a farm animals page: cows, goats, poultry, farming tips and daily farm life", "wild", "#farming #livestock #farmlife #poultry"),
    ("movies", "মুভি রিভিউ / আলোচনা", "a movies page: movie discussions, recommendations, trivia, genres (never invent plot facts you are unsure of; keep it opinion-style and spoiler-free)", "movie", "#movies #film #cinema #moviereview"),
    ("series", "ওয়েব সিরিজ / ড্রামা", "a web series and drama page: recommendations, discussions, spoiler-free thoughts", "movie", "#webseries #drama #bingewatch #series"),
    ("anime_cartoon", "অ্যানিমে / কার্টুন", "an anime and cartoons page: recommendations, discussions, fan questions (spoiler-free)", "anime", "#anime #cartoon #animelover #manga"),
    ("gaming", "গেমিং", "a gaming page: game tips, discussions, mobile and PC games, esports", "game", "#gaming #gamer #games #esports"),
    ("cricket", "ক্রিকেট", "a cricket page: cricket talk, fan questions, trivia, general discussion (no invented scores or news)", "sport", "#cricket #cricketlover #bpl #cricketfans"),
    ("football", "ফুটবল", "a football page: football talk, fan questions, trivia (no invented scores or transfer news)", "sport", "#football #soccer #footballfans #goal"),
    ("sports", "খেলাধুলা (সাধারণ)", "a general sports page: sports facts, motivation, fan questions", "sport", "#sports #athlete #fitness #game"),
    ("music", "গান / মিউজিক", "a music page: songs, genres, music talk and recommendations (never quote lyrics)", "music", "#music #song #musiclover #playlist"),
    ("facts", "মজার তথ্য / জানা-অজানা", "a fun facts page: surprising, verifiable general-knowledge facts", "learn", "#facts #didyouknow #knowledge #learning"),
    ("science", "বিজ্ঞান", "a science page: simple science explanations and discoveries", "learn", "#science #knowledge #stem #discovery"),
    ("history", "ইতিহাস", "a history page: well-known historical events and stories (only well-established facts)", "learn", "#history #historyfacts #heritage #past"),
    ("nature", "প্রকৃতি", "a nature page: landscapes, seasons, plants, weather moods", "nature", "#nature #naturelovers #landscape #beautiful"),
    ("photography", "ফটোগ্রাফি", "a photography page: photo tips, composition ideas, camera and phone photography", "nature", "#photography #photooftheday #photographer #phototips"),
    ("art_craft", "আর্ট / DIY / ক্রাফট", "an art, craft and DIY page: easy project ideas, techniques, inspiration", "art", "#art #diy #craft #handmade"),
    ("gardening", "বাগান / গাছ", "a gardening and plants page: plant care, balcony and terrace gardening tips", "nature", "#gardening #plants #plantlover #garden"),
    ("agriculture", "কৃষি", "an agriculture page: farming practices, crops, seasonal advice (general advice only)", "nature", "#agriculture #farming #crops #farmer"),
    ("cars_bikes", "গাড়ি / বাইক", "a cars and bikes page: vehicle talk, maintenance tips, riding and driving culture", "vehicle", "#cars #bikes #automotive #ride"),
    ("real_estate", "রিয়েল এস্টেট / প্লট-ফ্ল্যাট", "a real estate page: home buying tips, interior ideas, property advice (no invented prices or listings)", "home", "#realestate #property #home #investment"),
    ("jobs", "চাকরি / ক্যারিয়ার টিপস", "a jobs and career-tips page: CV, interview, skills advice (no fake job offers)", "learn", "#jobs #career #jobsearch #interviewtips"),
    ("apps_tips", "মোবাইল অ্যাপ / টিপস", "a mobile apps and phone tips page: useful features, tricks, app ideas", "product", "#apps #mobiletips #android #techtips"),
    ("online_income", "ফ্রিল্যান্সিং / অনলাইন কাজ", "a freelancing and online skills page: skills, tools, work habits (no income promises or get-rich claims)", "learn", "#freelancing #onlinework #skills #remotework"),
    ("finance_tips", "সঞ্চয় / ব্যক্তিগত অর্থ টিপস", "a personal money habits page: saving, budgeting basics (general habits only, no investment advice or promises)", "learn", "#savings #budgeting #money #financetips"),
    ("jewelry", "গহনা / জুয়েলারি", "a jewelry page: styles, occasions, care tips", "product", "#jewelry #accessories #gold #style"),
    ("bags_watch", "ব্যাগ / ঘড়ি / অ্যাক্সেসরিজ", "a bags, watches and accessories page: styling and care tips", "product", "#bags #watches #accessories #style"),
    ("baby_products", "বেবি প্রোডাক্ট / মা ও শিশু", "a mother-and-baby products page: everyday parenting tips, product ideas (no medical claims)", "product", "#baby #mom #parenting #babycare"),
    ("furniture", "ফার্নিচার", "a furniture page: styles, room layouts, care tips", "home", "#furniture #interior #homedecor #design"),
    ("electronics", "ইলেকট্রনিক্স / মোবাইল", "an electronics and mobile phones page: features explained, buying tips (no invented prices or specs)", "product", "#electronics #smartphone #gadgets #tech"),
    ("books", "বই / সাহিত্য", "a books page: reading habits, recommendations, book talk (never quote long passages)", "learn", "#books #reading #booklover #bookstagram"),
    ("poetry", "কবিতা / শায়েরি (মৌলিক)", "an original short-poetry and thoughts page: the AI writes its own original lines, never copies known poems or lyrics", "quote", "#poetry #words #feelings #writing"),
    ("quotes_love", "ভালোবাসা / সম্পর্কের উক্তি", "a relationship and love-thoughts page: gentle, respectful, original lines", "quote", "#love #relationship #feelings #quotes"),
    ("memes_fun", "মিম / হাসির পোস্ট", "a humour page: light, clean, relatable jokes and polls (no offensive or targeted humour)", "people", "#funny #memes #humor #relatable"),
    ("salon_hair", "সেলুন / হেয়ার কেয়ার", "a salon and hair-care page: hair styles, care routines, grooming tips", "product", "#hair #salon #haircare #hairstyle"),
    ("mehendi_bridal", "মেহেদি / বিয়ে / ইভেন্ট", "a mehendi, bridal and events page: ideas for weddings, decor, looks", "product", "#wedding #bridal #mehendi #event"),
    ("restaurant", "রেস্টুরেন্ট / ক্যাফে", "a restaurant or cafe page: dishes, ambience, dining ideas (no invented prices or offers)", "food", "#restaurant #foodie #cafe #dining"),
    ("street_food", "স্ট্রিট ফুড", "a street food page: local snacks, food culture, taste talk", "food", "#streetfood #foodie #snacks #localfood"),
    ("bakery_cake", "কেক / বেকারি", "a bakery and cake page: cake designs, baking tips, celebration ideas", "food", "#cake #bakery #dessert #baking"),
    ("tea_coffee", "চা / কফি", "a tea and coffee page: brewing, moods, cafe culture", "food", "#coffee #tea #coffeelover #chai"),
    ("gym_yoga", "জিম / যোগব্যায়াম", "a gym and yoga page: workouts, form tips, routines, motivation (general fitness only)", "sport", "#gym #yoga #workout #fitnessmotivation"),
    ("language_learning", "ভাষা শেখা (ইংরেজি ইত্যাদি)", "a language-learning page: daily words, phrases, grammar tips", "learn", "#learnenglish #vocabulary #language #study"),
    ("kids_stories", "শিশুদের গল্প / ছড়া", "a kids stories and rhymes page: short original child-friendly stories and rhymes", "people", "#kidsstories #rhymes #children #storytime"),
    ("quiz_trivia", "কুইজ / ধাঁধা", "a quiz and riddles page: fun questions with options for people to answer in comments", "learn", "#quiz #trivia #riddle #brainteaser"),
    ("travel_country", "দেশ ও সংস্কৃতি পরিচিতি", "a country-and-culture page about the target country (see the page description): places, food, traditions, language, daily life", "nature", "#travel #culture #country #explore"),
    ("devotional", "ভক্তি / আধ্যাত্মিক (সাধারণ)", "a devotional and spiritual-thoughts page: gentle, respectful, non-controversial reflections", "quote", "#spiritual #peace #devotion #mindfulness"),
]
for _id, _bn, _desc, _st, _tags in _MORE:
    CATEGORIES[_id] = {"bn": _bn, "desc": _desc, "styles": _STYLE[_st], "tags": _tags.split()}

# code -> (name for the AI, can a text card be drawn in it with our fonts?)
LANGUAGES = {
    "bn": ("Bengali (Bangla)", True), "en": ("English", True), "hi": ("Hindi", False), "ur": ("Urdu", False),
    "ar": ("Arabic", False), "es": ("Spanish", True), "fr": ("French", True), "pt": ("Portuguese", True),
    "id": ("Indonesian", True), "ms": ("Malay", True), "tr": ("Turkish", True), "de": ("German", True),
    "ta": ("Tamil", False), "ne": ("Nepali", False), "it": ("Italian", True), "nl": ("Dutch", True), "pl": ("Polish", True),
    "vi": ("Vietnamese", True), "fil": ("Filipino (Tagalog)", True), "sw": ("Swahili", True), "ru": ("Russian", False),
    "fa": ("Persian (Farsi)", False), "th": ("Thai", False), "ja": ("Japanese", False), "ko": ("Korean", False),
    "zh": ("Chinese (Simplified)", False), "te": ("Telugu", False), "mr": ("Marathi", False), "pa": ("Punjabi", False),
    "si": ("Sinhala", False), "my": ("Burmese", False),
}

CARD_BADGE_EN = {"default": "Today's thought"}
CTA = {"bn": "আপনার মতামত কমেন্টে লিখুন", "en": "Tell us what you think in the comments"}

# used only when the AI is unavailable: simple, safe, generic lines (never claims, prices or offers)
FALLBACK_LINES = {
    "bn": [("আজকের দিনটা হোক সুন্দর\nছোট ছোট আনন্দে ভরা", "নতুন একটা দিন, নতুন সুযোগ ✨\nআজ আপনার দিনটা কেমন কাটছে? কমেন্টে জানান!"),
           ("ভালো কিছু শুরু করার\nসেরা সময় এখনই", "দেরি না করে আজই ছোট্ট একটা পদক্ষেপ নিন 🌱\nআপনি আজ কী শুরু করছেন?"),
           ("নিজের জন্য একটু\nসময় বের করুন", "ব্যস্ততার মাঝেও নিজেকে ভালো রাখা জরুরি 💛\nআপনি কীভাবে নিজেকে সময় দেন?"),
           ("ছোট অভ্যাস\nবড় পরিবর্তন আনে", "প্রতিদিনের একটা ভালো অভ্যাস জীবন বদলে দিতে পারে 🌟\nআপনার প্রিয় অভ্যাস কোনটা?"),
           ("হাসিই সবচেয়ে সুন্দর\nপোশাক", "আজ কাউকে একটা হাসি উপহার দিন 😊\nআপনার দিনের সেরা মুহূর্ত কোনটা?"),
           ("স্বপ্ন দেখুন\nআর এগিয়ে চলুন", "প্রতিটা বড় অর্জন শুরু হয় একটা ছোট ইচ্ছা থেকে 🚀\nআপনার স্বপ্ন কী?")],
    "en": [("Make today\na good one", "A fresh day and a fresh chance ✨\nWhat is the best part of your day so far? Tell us below!"),
           ("The best time to start\nis right now", "Take one small step today 🌱\nWhat are you starting this week?"),
           ("Take a little time\nfor yourself", "Looking after yourself is never wasted time 💛\nHow do you recharge?"),
           ("Small habits\nbig changes", "One good habit a day can change a lot 🌟\nWhat is your favourite daily habit?"),
           ("A smile is the best\nthing you can wear", "Share one smile with someone today 😊\nWhat made you smile recently?"),
           ("Dream big\nkeep moving", "Every big achievement starts with a small wish 🚀\nWhat is your dream?")],
}


# --------------------------------------------------------------------------------------
# the big category tree (dashboard/data/categories.json) and the per-post topic
# --------------------------------------------------------------------------------------

_TREE_FILE = Path(__file__).parent / "dashboard" / "data" / "categories.json"
_TREE_INDEX: dict[str, dict] | None = None
CURRENT_TOPIC: dict = {}  # set by the runner for every post: {"en": "A > B > C", "bn": "...", "leaf_en", "leaf_bn", "main"}
ADULT_RULES = (" This is an adults-only education/lifestyle page: keep it strictly Facebook-policy compliant - educational, respectful and "
               "non-explicit, no nudity, no graphic sexual description, no sexual services, nothing involving minors.")


def _tree_index() -> dict[str, dict]:
    """English path ('Food & Cooking > Street Food > Fuchka') -> {'bn': ..., 'leaf_en', 'leaf_bn', 'main'}."""
    global _TREE_INDEX
    if _TREE_INDEX is not None:
        return _TREE_INDEX
    index: dict[str, dict] = {}
    try:
        data = json.loads(_TREE_FILE.read_text(encoding="utf-8"))
    except Exception as exc:  # the AI still works from the written path even without the file
        print(f"category tree not loaded ({type(exc).__name__})")
        data = {"main": []}

    def walk(en_parts, bn_parts, nodes, main):
        for node in nodes:
            en_p, bn_p = en_parts + [node[0]], bn_parts + [node[1]]
            index[" > ".join(en_p)] = {"bn": " > ".join(bn_p), "leaf_en": node[0], "leaf_bn": node[1], "main": main}
            if len(node) > 2:
                walk(en_p, bn_p, node[2], main)

    for m in data.get("main", []):
        index[m["en"]] = {"bn": m["bn"], "leaf_en": m["en"], "leaf_bn": m["bn"], "main": m["en"]}
        walk([m["en"]], [m["bn"]], m.get("c", []), m["en"])
    _TREE_INDEX = index
    return index


def topic_paths(account: dict) -> list[str]:
    raw = account.get("categoryPaths") or []
    return [str(p).strip() for p in raw if str(p).strip()] if isinstance(raw, list) else []


def select_topic(account: dict, number: int) -> dict:
    """Picks the topic of THIS post from the page's chosen categories (rotating); {} when none was chosen."""
    CURRENT_TOPIC.clear()
    paths = topic_paths(account)
    if not paths:
        return {}
    path = paths[number % len(paths)]
    info = _tree_index().get(path)
    leaf = path.split(" > ")[-1]
    CURRENT_TOPIC.update({"en": path, "bn": (info or {}).get("bn", path), "leaf_en": (info or {}).get("leaf_en", leaf),
                          "leaf_bn": (info or {}).get("leaf_bn", leaf), "main": (info or {}).get("main", path.split(" > ")[0])})
    return CURRENT_TOPIC


def topic_label(account: dict) -> str:
    if CURRENT_TOPIC:
        return CURRENT_TOPIC["leaf_bn"] if language_code(account) == "bn" else CURRENT_TOPIC["leaf_en"]
    return ""


def category_info(account: dict) -> dict:
    return CATEGORIES.get(str(account.get("category") or "").strip(), CATEGORIES["other"])


def language_code(account: dict) -> str:
    return str(account.get("language") or "en").strip() or "en"


def language_name(code: str) -> str:
    return LANGUAGES.get(code, (code, False))[0]  # an unknown code is passed to the AI as written (e.g. "Thai")


def can_draw_card(code: str) -> bool:
    return LANGUAGES.get(code, (code, False))[1]


def niche_text(account: dict) -> str:
    info = category_info(account)
    extra = str(account.get("niche") or "").strip()
    country = str(account.get("country") or "").strip()
    text = info["desc"]
    if CURRENT_TOPIC:  # the admin picked exact topics: this post must be about this one and nothing else
        text = (f"a page whose content topic is STRICTLY: '{CURRENT_TOPIC['en']}' ({CURRENT_TOPIC['bn']}). EVERY post must be specifically about "
                f"'{CURRENT_TOPIC['leaf_en']}' (or a concrete aspect of it) - never generic motivation, greetings, good-morning wishes or a different subject")
        if CURRENT_TOPIC["main"].startswith("18+"):
            text += "." + ADULT_RULES
    elif topic_paths(account):
        text = "a page whose content topics are: " + "; ".join(topic_paths(account)[:6]) + ". Every post must be about one of these topics"
    text += (f". Page description from the admin: {extra}" if extra else "")
    if country:
        text += f". Target audience / country: {country} (use local context, culture and seasons of that country)"
    return text


# --------------------------------------------------------------------------------------
# hashtags
# --------------------------------------------------------------------------------------

_PUNCT = set("#.,;:!?\"'()[]{}<>/\\|*&^%$@~`+=-_“”‘’।॥…")


def clean_tags(tags, limit: int = 4) -> list[str]:
    if isinstance(tags, str):
        tags = re.split(r"[\s,]+", tags)
    out: list[str] = []
    for raw in tags or []:
        body = "".join(ch for ch in str(raw) if not ch.isspace() and ch not in _PUNCT)
        if 2 <= len(body) <= 30 and f"#{body}".lower() not in [t.lower() for t in out]:
            out.append(f"#{body}")
        if len(out) >= limit:
            break
    return out


def tag_line(account: dict, ai_tags, brand_tag: str = "") -> str:
    """hashtagMode: auto = only the AI's 3-4 tags, fixed = only yours, both = AI tags + yours."""
    mode = str(account.get("hashtagMode") or "auto")
    fixed = clean_tags(str(account.get("hashtags") or ""), limit=8)
    fixed_text = " ".join(fixed) if fixed else ""
    ai = clean_tags(ai_tags, 4)
    if mode == "fixed" and fixed_text:
        return fixed_text
    if mode == "both":
        return " ".join(dict.fromkeys(ai + fixed)) or brand_tag
    if CURRENT_TOPIC and not ai:  # AI gave no tags: tags from the chosen topic itself (never the old category's tags)
        own = clean_tags([CURRENT_TOPIC["leaf_bn"], CURRENT_TOPIC["leaf_en"], CURRENT_TOPIC["main"].split(" / ")[0]], 3)
        return " ".join(own) or fixed_text or brand_tag
    return " ".join(ai) or fixed_text or " ".join(category_info(account)["tags"][:4]) or brand_tag


# --------------------------------------------------------------------------------------
# Gemini (text / vision)
# --------------------------------------------------------------------------------------

LAST_AI_ERROR = {"msg": ""}


def _gemini_json(prompt: str, image: Path | None = None) -> dict | None:
    if not ai_caption.KEY:
        LAST_AI_ERROR["msg"] = "Gemini key বসানো নেই"
        return None
    parts: list = [{"text": prompt}]
    if image is not None and image.exists():
        with Image.open(image) as opened:
            img = ImageOps.exif_transpose(opened).convert("RGB")
        img.thumbnail((1024, 1024))
        buf = io.BytesIO()
        img.save(buf, "JPEG", quality=85)
        parts.append({"inline_data": {"mime_type": "image/jpeg", "data": base64.b64encode(buf.getvalue()).decode("ascii")}})
    config = {"temperature": 1.0, "maxOutputTokens": 1200, "responseMimeType": "application/json"}
    body = {"contents": [{"parts": parts}], "generationConfig": dict(config)}
    body["generationConfig"]["thinkingConfig"] = {"thinkingBudget": 0}
    try:
        response = ai_caption.generate(body, timeout=90)
    except Exception as exc:
        LAST_AI_ERROR["msg"] = str(exc)[:200]
        raise
    LAST_AI_ERROR["msg"] = ""
    text = "".join(p.get("text", "") for p in response.json()["candidates"][0]["content"]["parts"]).strip()
    text = re.sub(r"^```(?:json)?|```$", "", text).strip()
    data = json.loads(text)
    return data if isinstance(data, dict) else None


def _norm(text: str) -> str:
    return re.sub(r"\W+", "", str(text).lower())


def is_repeat(topic: str, history: list[str]) -> bool:
    key = _norm(topic)
    return bool(key) and any(_norm(h) == key for h in history)


def _avoid(history: list[str]) -> str:
    return "; ".join(history[-40:]) or "none yet"


_COMMON_RULES = (
    "Rules: never invent prices, discounts, offers, phone numbers, statistics, medical cures or guarantees. "
    "Stay neutral and respectful: no party-biased politics, no religious arguments, no insults, nothing offensive. Sound like a real, friendly page admin, not a robot. "
    "Hashtags: give 4 popular, currently widely-used hashtags that really fit THIS post (mix of broad and specific), "
    "written in the post's language or in English if that is how people search for it; no spaces inside a tag."
)


def card_content(account: dict, brand: str, history: list[str]) -> dict | None:
    """{'topic','h','c','tags'} - headline for the card, caption, hashtags. None if the AI is unavailable."""
    lang_code = language_code(account)
    lang = language_name(lang_code)
    prompt = (
        f"You write Facebook posts for the page '{brand}', {niche_text(account)}.\n"
        f"Write ONE brand-new, original post in {lang}. Today is {date.today():%A, %d %B %Y}. "
        "It must be about something specific and interesting for this kind of page (a tip, a thought, a question, "
        "a mini-story, a 'did you know', a poll) - not a generic greeting.\n"
        f"Topics already used (do NOT repeat or paraphrase any): {_avoid(history)}\n"
        'Return ONLY JSON: {"topic": "2-6 English words naming the idea", '
        f'"h": "big text printed on a picture card, in {lang}, max 70 characters, up to 3 lines separated by \\n, '
        'no emoji, no hashtags", '
        f'"c": "the Facebook caption in {lang}, 2 to 4 short lines, 1 to 3 emoji, ends with a question or friendly call to comment", '
        '"tags": ["#tag1", "#tag2", "#tag3", "#tag4"]}\n' + _COMMON_RULES
    )
    for _ in range(2):
        try:
            data = _gemini_json(prompt)
        except Exception as exc:
            print(f"AI card text failed ({type(exc).__name__})"); LAST_AI_ERROR["msg"] = LAST_AI_ERROR["msg"] or type(exc).__name__
            return None
        if not data:
            return None
        topic = " ".join(str(data.get("topic") or data.get("h") or "").split())[:80]
        h = ai_caption._clean_card_text(str(data.get("h", "")))
        c = str(data.get("c", "")).strip()
        if not (3 <= len(h) <= 160 and 15 <= len(c) <= 900):
            print("AI card text rejected (length).")
            continue
        if is_repeat(topic, history):
            prompt += f"\nIMPORTANT: '{topic}' was already used. Pick a completely different idea."
            continue
        return {"topic": topic or h, "h": h, "c": c, "tags": clean_tags(data.get("tags"))}
    return None


def media_caption(account: dict, brand: str, preview: Path | None, hint: str, is_video: bool, history: list[str]) -> dict | None:
    """Caption + 3-4 hashtags written from the picture (or the video's cover frame). None if unavailable."""
    if preview is None:
        return None
    lang = language_name(language_code(account))
    prompt = (
        f"You write Facebook captions for the page '{brand}', {niche_text(account)}.\n"
        f"Look at this {'video cover frame (it is a frame of a video)' if is_video else 'picture'} and write a caption in {lang}: "
        "2 to 4 short lines, at most 400 characters, 1 to 3 fitting emoji, ending with a simple question that invites a comment. "
        "Describe only what you can really see (and what the file name suggests: "
        f"'{hint}'); relate it naturally to the page's category. Do not invent details.\n"
        'Return ONLY JSON: {"caption": "...", "tags": ["#tag1", "#tag2", "#tag3", "#tag4"]}\n' + _COMMON_RULES
    )
    try:
        data = _gemini_json(prompt, preview)
    except Exception as exc:
        print(f"AI media caption failed ({type(exc).__name__})"); LAST_AI_ERROR["msg"] = LAST_AI_ERROR["msg"] or type(exc).__name__
        return None
    if not data:
        return None
    caption = str(data.get("caption", "")).strip()
    if not 15 <= len(caption) <= 900:
        return None
    return {"caption": caption, "tags": clean_tags(data.get("tags"))}


STYLE_POOL = [
    "candid realistic photograph, natural light", "cinematic wide shot, golden hour", "vibrant flat illustration, bold colours",
    "dramatic low-angle action shot, sharp motion", "macro close-up with shallow depth of field", "retro vintage poster artwork, no lettering",
    "clean minimalist composition on a soft pastel background", "bright 3D rendered scene, playful and glossy", "watercolor painting, soft edges",
    "moody evening photograph, deep shadows and warm highlights", "top-down flat-lay arrangement, tidy and colourful",
    "bold graphic collage, layered shapes", "documentary-style street photograph", "dreamy soft-focus photograph, pastel tones",
    "high-contrast black-and-white photograph with one colour accent", "isometric illustration, detailed miniature scene",
]
SUBJECT_ANGLES = ["the main subject doing something characteristic", "a close detail of its most recognisable part", "the surrounding place or setting",
                  "the tools / equipment / ingredients involved", "a group of people enjoying it together", "a dramatic key moment",
                  "a calm quiet moment before or after", "a creative symbolic scene about it", "a beginner learning or trying it",
                  "a celebration or achievement related to it"]
_IDEA_TEMPLATES = {
    "bn": ["{t} নিয়ে আপনার ভাবনা কী? কমেন্টে জানান 👇", "আজকের ছবির বিষয়: {t} ✨\nএটা কেমন লাগল? কমেন্টে লিখুন 💬",
           "{t} — আপনার সবচেয়ে প্রিয় অংশ কোনটা? 👇", "{t} ভালোবাসেন? তাহলে এই পোস্টে একটা ❤️ দিন আর আপনার মতামত লিখুন!",
           "এই ছবিটা দেখে {t} এর কথা মনে পড়ল! আপনার কী মনে হয়? 🤔", "{t} নিয়ে নতুন কিছু জানতে চান? কমেন্টে আপনার প্রশ্ন লিখুন 💡"],
    "en": ["What do you think about {t}? Tell us below 👇", "Today's picture: {t} ✨\nHow does it look to you? Comment below 💬",
           "{t} — what is your favourite part? 👇", "Love {t}? Drop a ❤️ and share your thoughts!",
           "This one made us think of {t}! What do you think? 🤔", "Want to know more about {t}? Ask your question in the comments 💡"],
}


def template_image_idea(account: dict, number: int) -> dict | None:
    """No AI text available: still a picture that is clearly about the chosen topic (the free picture service needs no key)."""
    if not CURRENT_TOPIC:
        return None
    rnd = random.Random(f"{CURRENT_TOPIC['en']}-{number}-{os.urandom(2).hex()}")
    leaf, main = CURRENT_TOPIC["leaf_en"], CURRENT_TOPIC["main"]
    style = rnd.choice(STYLE_POOL)
    angle = rnd.choice(SUBJECT_ANGLES)
    context = " > ".join(CURRENT_TOPIC["en"].split(" > ")[-3:])
    prompt = (f"{angle} of: {context}. Topic: {leaf} (field: {main}). Style: {style}. Portrait 4:5, professional, scroll-stopping, original. "
              "Generic anonymous people are fine when natural, but never a specific real person's likeness or a famous character. "
              "Absolutely no text, letters, logos or watermarks in the image.")
    if main.startswith("18+"):
        prompt += " Tasteful, non-sexual, fully clothed, educational lifestyle imagery only."
    code = "bn" if language_code(account) == "bn" else "en"
    label = topic_label(account) or leaf
    caption = rnd.choice(_IDEA_TEMPLATES[code]).format(t=label)
    return {"topic": f"{leaf} ({style.split(',')[0]})", "prompt": prompt, "c": caption, "tags": [], "style": style}


def image_idea(account: dict, brand: str, history: list[str], number: int) -> dict | None:
    """{'topic','prompt','c','tags'} for a unique AI picture."""
    info = category_info(account)
    lang = language_name(language_code(account))
    if CURRENT_TOPIC:  # every post a different look and a different aspect of the topic
        rnd = random.Random(f"{CURRENT_TOPIC['en']}-{number}-{os.urandom(2).hex()}")
        style = rnd.choice(STYLE_POOL)
        angle = rnd.choice(SUBJECT_ANGLES)
    else:
        style = info["styles"][number % len(info["styles"])]
        angle = ""
    prompt = (
        f"You plan one social-media picture + caption for the page '{brand}', {niche_text(account)}.\n"
        f"Today is {date.today():%A, %d %B %Y}. Visual style to use: {style}.\n"
        + (f"Show this aspect of the topic: {angle}. The picture MUST clearly be about the topic itself "
           f"(for example for sports: the players/action/equipment/stadium of that sport) - not an abstract or unrelated image.\n" if angle else "")
        +
        f"Ideas already used (do NOT repeat or paraphrase): {_avoid(history)}\n"
        'Return ONLY JSON: {"topic": "2-6 English words", '
        '"prompt": "a detailed ENGLISH image-generation prompt: one clear subject, composition, lighting, colour palette, mood; '
        'portrait 4:5; professional, scroll-stopping, original; absolutely NO text, letters, logos or watermarks in the image; '
        'generic anonymous people are fine when natural (e.g. a cricketer in action) but never a specific real person or famous character", '
        f'"c": "the Facebook caption in {lang}, 2 to 4 short lines, 1 to 3 emoji, ends with a question", '
        '"tags": ["#tag1", "#tag2", "#tag3", "#tag4"]}\n' + _COMMON_RULES
    )
    for _ in range(2):
        try:
            data = _gemini_json(prompt)
        except Exception as exc:
            print(f"AI image idea failed ({type(exc).__name__})"); LAST_AI_ERROR["msg"] = LAST_AI_ERROR["msg"] or type(exc).__name__
            return None
        if not data:
            return None
        topic = " ".join(str(data.get("topic", "")).split())[:80]
        img_prompt = str(data.get("prompt", "")).strip()
        caption = str(data.get("c", "")).strip()
        if len(img_prompt) < 20 or not 15 <= len(caption) <= 900:
            continue
        if is_repeat(topic, history):
            prompt += f"\nIMPORTANT: '{topic}' was already used. Pick a completely different idea."
            continue
        return {"topic": topic or img_prompt[:40], "prompt": img_prompt, "c": caption, "tags": clean_tags(data.get("tags")),
                "style": style}
    return None


# --------------------------------------------------------------------------------------
# picture makers
# --------------------------------------------------------------------------------------

def _save_jpeg(raw: bytes, out: Path) -> Path | None:
    try:
        img = Image.open(io.BytesIO(raw)).convert("RGB")
    except Exception:
        return None
    if min(img.size) < 400:
        return None
    img = ImageOps.fit(img, (1080, 1350)) if abs(img.width / img.height - 0.8) > 0.12 else img
    img.thumbnail((1600, 1600))
    out.parent.mkdir(parents=True, exist_ok=True)
    img.save(out, "JPEG", quality=92, optimize=True)
    return out


_IMAGE_MODELS: list[list[str]] = []


def _gemini_image(prompt: str, out: Path) -> Path | None:
    if not ai_caption.KEY:
        return None
    models = []
    for name in (os.getenv("GEMINI_IMAGE_MODEL", "").strip(), "gemini-2.5-flash-image", "gemini-3.1-flash-lite-image"):
        if name and name not in models:
            models.append(name)
    if not _IMAGE_MODELS:
        _IMAGE_MODELS.append(ai_caption.discover_models("image"))  # what this key is really allowed to use
    models += [m for m in _IMAGE_MODELS[0] if m not in models][:3]
    for model in models:
        try:
            response = requests.post(
                f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
                headers={"x-goog-api-key": ai_caption.KEY, "Content-Type": "application/json"},
                json={"contents": [{"parts": [{"text": prompt}]}],
                      "generationConfig": {"responseModalities": ["TEXT", "IMAGE"], "imageConfig": {"aspectRatio": "4:5"}}},
                timeout=150)
            response.raise_for_status()
            for part in response.json()["candidates"][0]["content"]["parts"]:
                data = part.get("inlineData") or part.get("inline_data")
                if data and data.get("data"):
                    saved = _save_jpeg(base64.b64decode(data["data"]), out)
                    if saved:
                        return saved
            print(f"Gemini image ({model}): no picture in the answer.")
        except Exception as exc:
            print(f"Gemini image ({model}) failed: {type(exc).__name__}")
    return None


def _pollinations(prompt: str, out: Path, seed: int) -> Path | None:
    url = "https://image.pollinations.ai/prompt/" + urllib.parse.quote(prompt[:900])
    for model in ("flux", ""):
        try:
            params = {"width": 1080, "height": 1350, "seed": seed, "nologo": "true"}
            if model:
                params["model"] = model
            response = requests.get(url, params=params, timeout=150)
            response.raise_for_status()
            saved = _save_jpeg(response.content, out)
            if saved:
                return saved
        except Exception as exc:
            print(f"Pollinations ({model or 'default'}) failed: {type(exc).__name__}")
    return None


def generate_image(prompt: str, out: Path, seed: int) -> tuple[Path | None, str]:
    """Returns (file or None, name of the service that made it)."""
    full = prompt.strip() + " High quality, sharp details, balanced composition, no text, no watermark, no logo."
    made = _gemini_image(full, out)
    if made:
        return made, "Gemini"
    made = _pollinations(full, out, seed)
    if made:
        return made, "Pollinations"
    return None, ""


_TOPIC_FALLBACK = {
    "bn": ["আজকের বিষয়: {t}\nএ নিয়ে আপনার অভিজ্ঞতা কী? কমেন্টে জানান 👇", "{t} নিয়ে আপনি কতটা জানেন?\nআপনার মতামত কমেন্টে লিখুন 👇",
           "{t} নিয়ে আপনার কী ভাবনা?\nকমেন্টে লিখুন, আলোচনা করি 💬"],
    "en": ["Today's topic: {t}\nWhat is your experience with it? Tell us in the comments 👇", "How much do you know about {t}?\nShare your view below 👇",
           "What are your thoughts on {t}?\nLet's talk in the comments 💬"],
}


def fallback_card(account: dict, number: int) -> dict:
    code = "bn" if language_code(account) == "bn" else "en"
    if CURRENT_TOPIC:  # AI unavailable: still stay on the chosen topic instead of a generic line
        leaf = topic_label(account) or CURRENT_TOPIC["leaf_en"]
        tmpl = _TOPIC_FALLBACK[code][random.Random(f"tf-{number}").randrange(len(_TOPIC_FALLBACK[code]))]
        words = leaf.split()
        head = leaf if len(words) < 3 else " ".join(words[: (len(words) + 1) // 2]) + "\n" + " ".join(words[(len(words) + 1) // 2:])
        return {"topic": leaf, "h": head, "c": tmpl.format(t=leaf), "tags": []}
    lines = FALLBACK_LINES[code]
    h, c = lines[random.Random(f"fb-{number}").randrange(len(lines))]
    return {"topic": h.replace("\n", " "), "h": h, "c": c, "tags": []}
