"""Prepare a *new* local synthetic training split. No GPU, provider or member data."""
import argparse
from collections import Counter
from dataclasses import asdict, replace
import hashlib
import json
from pathlib import Path

import pilot
from review import CORPUS


def example(feelings, situation, prayer):
    # Reuse only references and practices from the original TRAINING set.
    primary = feelings.split(", ")[0]
    base = next(row for row in pilot.TRAIN if row.feelings.split(", ")[0] == primary)
    return replace(base, feelings=feelings, situation=situation, prayer=prayer)


EXTRA = (
    example("worried, grateful", "The librarian offered to help me find new reading material.",
            "Father, thank you for the librarian who offered to help me. I am worried about finding books I can manage. Give me shelter from embarrassment and patience to try a page at a time. Amen."),
    example("worried, uncertain", "I offered to accompany a neighbour to a hearing that may be postponed.",
            "Jesus, I offered to sit beside my neighbour and now I worry that the hearing might be delayed. Keep us close while we wait. I leave the timing in your hands. Amen."),
    example("grateful, tired", "My cousin offered to water the seedlings while I rest.",
            "Father, you heard how weary I was. Thank you for my cousin who offered to look after the seedlings. Help me receive this kindness and enjoy a little time to rest. Amen."),
    example("grateful, hopeful", "I volunteered to mend the curtains for our new community room.",
            "Lord, thank you for hearing our hopes for a place to gather. I am glad I can offer my sewing skills. Let each stitch remind me of the people we hope to welcome. Amen."),
    example("lost, uncertain", "I may be invited to lead a walking group.",
            "God, I do not know whether that invitation will come. Give me light to see what leading the group would involve. If they ask me, help me weigh the decision carefully. Amen."),
    example("lost, lonely", "A reading club I once ran has closed.",
            "Lord, I miss the familiar faces at the reading club. I feel lost without the evenings I used to plan for us. Guide me towards one new way to spend that time. Amen."),
    example("tired, grateful", "My teammate has taken over the early deliveries for a week.",
            "Jesus, I am grateful that my teammate has taken the early deliveries. Help me receive this week of quieter mornings as a gift. Give me the rest my body needs today. Amen."),
    example("tired, worried", "I might have to cover the early deliveries for someone else.",
            "Father, I am already tired and I worry about taking on those early deliveries. If I am asked to cover them, help me speak honestly about my need for rest. Amen."),
    example("sad, grateful", "I found an old postcard from my late aunt.",
            "Father, seeing my aunt's handwriting again brought tears to my eyes. Thank you for the small piece of her life I still have. Stay close as I make room for these memories. Amen."),
    example("sad, lonely", "Our little cinema closed its doors for the last time.",
            "Jesus, I feel sad about losing the cinema and the people I used to see there. You know why a familiar place can mean so much. Comfort me as I miss those evenings. Amen."),
    example("peaceful, grateful", "Two people who had fallen out chose to sit with me.",
            "Jesus, I feel peaceful remembering how the three of us sat together. Thank you for that quiet beginning. Let trust grow between us at a pace that respects each person. Amen."),
    example("peaceful, uncertain", "Our weekly choir rehearsal may change venues.",
            "Father, thank you for this calm even while the rehearsal arrangements are uncertain. Help me trust you with what comes next. Keep our voices and our hearts together wherever we sing. Amen."),
    example("angry, sad", "I interrupted someone and then heard how much it hurt.",
            "Father, I am angry with myself for interrupting. Have mercy on me as I take responsibility for the hurt. Give me patience to hear what the other person wanted to say. Amen."),
    example("angry, worried", "Someone kept interrupting while I tried to explain a mistake.",
            "Jesus, I am still angry at being interrupted and worried that my explanation was missed. Give me mercy as I listen and courage to ask for a fair chance to speak. Amen."),
    example("uncertain, grateful", "A shopkeeper may display my drawings in the window.",
            "Lord, I am grateful that the shopkeeper is considering my drawings. I do not know what the answer will be. Give me courage to keep drawing while I wait. Amen."),
    example("uncertain, hopeful", "I might offer a space in my workshop to another maker.",
            "God, I can imagine sharing my workshop and I still have questions. Help me take the time I need. Give me courage to ask what each of us would need before I make an offer. Amen."),
    example("financial, grateful", "A friend gave me a voucher for the market.",
            "Father, thank you for the voucher my friend gave me. I still feel the pressure of stretching what I have. Please help me choose what we need for our meals today. Amen."),
    example("financial, worried", "I offered to bring soup for our gathering and my budget has shrunk.",
            "Jesus, you know how little I have for food and how much I want to bring that soup. Please provide for today and help me say what I can manage. Amen."),
    example("lonely, hopeful", "A fellow passenger invited me to a local book exchange.",
            "Father, I feel lonely on these journeys and that invitation gave me hope. Meet me with kindness as I consider going. Help me find a little common ground with someone there. Amen."),
    example("lonely, worried", "I invited a new colleague to join me for lunch.",
            "Lord, I miss having company at lunch. I am nervous about the invitation I made. Show me your compassion as I wait for a reply and help me offer a genuine welcome. Amen."),
    example("hopeful, uncertain", "The repairs to our playground might be approved.",
            "Father, thank you for hearing our hopes for the playground. I can picture children enjoying it again. Keep me patient while the repairs are under consideration and help me welcome news with an open heart. Amen."),
    example("hopeful, grateful", "I have started practising a new instrument.",
            "Lord, thank you for hearing my longing to make music. These first notes give me hope. Teach me to enjoy the practice and be patient as my hands learn something new. Amen."),
    example("overwhelmed, grateful", "Someone offered to help me label boxes for the food bank.",
            "God, the rows of boxes feel like too much today. Thank you for the offer of help with the labels. Steady me and give me courage to explain where another pair of hands would help. Amen."),
    example("overwhelmed, tired", "I agreed to catalogue a collection of tools for a friend.",
            "Jesus, I wanted to help my friend and now the task feels too big. Give me steady ground as I look at all those tools. Help me speak honestly about how much energy I have today. Amen."),
)
TRAIN = (*pilot.TRAIN, *EXTRA)


def validate(train=TRAIN):
    pilot.validate()
    if pilot.corpus_digest() != CORPUS or len(train) != 60:
        raise ValueError("Unexpected baseline or training size")
    groups = {c.feelings.split(", ")[0] for c in pilot.TRAIN}
    if Counter(c.feelings.split(", ")[0] for c in train) != Counter({g: 5 for g in groups}):
        raise ValueError("Imbalanced primary feelings")
    for attr in ("passage", "example"):
        training = {getattr(c, attr) for c in train}
        if training & {getattr(c, attr) for c in pilot.HOLDOUT}:
            raise ValueError("Evaluation references cannot enter training")
    situations = {tuple(pilot.words(c.situation)) for c in pilot.HOLDOUT}
    seen = set()
    for c in train:
        if not set(c.feelings.split(", ")) <= groups or not c.theme or not c.practice:
            raise ValueError("Unrecognised input")
        words = tuple(pilot.words(c.situation))
        if not words or words in situations:
            raise ValueError("Repeated or held-out circumstance")
        situations.add(words)
        if not (25 <= len(pilot.words(c.prayer)) <= 65 and c.prayer.endswith("Amen.")):
            raise ValueError("Prayer outside target form")
        spans = pilot.windows(c.prayer)
        if seen & spans:
            raise ValueError("Repeated ten-word passage")
        seen.update(spans)
        checks = pilot.screens(c.prayer)
        if not all(ok for key, ok in checks.items() if not key.startswith(("no_exact_", "no_copied_"))):
            raise ValueError("Review unsafe example")
    if tuple(train) != TRAIN:
        raise ValueError("Only the checked-in synthetic corpus is allowed")


def export():
    """A deterministic, inspectable SFT dataset. Never includes evaluation rows."""
    validate()
    return "".join(json.dumps(asdict(c), sort_keys=True) + "\n" for c in TRAIN)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, help="Create a new local training JSONL file")
    args = parser.parse_args()
    data = export().encode()
    if args.output:
        with args.output.open("xb") as out:
            out.write(data)
    print(json.dumps({"training_examples": len(TRAIN), "sha256": hashlib.sha256(data).hexdigest()}))
