export default function FAQ() {
    const faqs = [
        {
            question: "How do we RSVP?",
            answer: (
                <>
                    You can submit your RSVP on the <a href="/rsvp" className="text-sage hover:underline">RSVP page</a>. Your password is included in your wedding invitation. If you do not have your password, please email us at <a href="mailto:aryaandchrista@gmail.com" className="text-sage hover:underline">aryaandchrista@gmail.com</a>, or send us a text message.
                </>
            ),
        },
        {
            question: "What days should we arrive and depart?",
            answer: "We suggest arriving on Thursday, December 10th and departing on Sunday, December 13th to ensure you have plenty of time to enjoy the festivities!",
        },
        {
            question: "Are children welcome?",
            answer: "Yes! The Cape is a family-friendly hotel, and children are welcome to celebrate with us.",
        },
        {
            question: "Will the wedding be indoors or outdoors?",
            answer: "The ceremony will be outdoors. The reception will be at an indoor/outdoor venue until 11pm when the doors will close and it will be indoor only.",
        },
        {
            question: "What is the dress code?",
            answer: (
                <>
                    The welcome boat party is <strong>Coastal Cocktail</strong>, the ceremony and reception are <strong>Coastal Formal</strong>, and the after party is <strong>Come as You Are, or Switch Into Party Mode</strong>. You can find more details for each on the <a href="/itinerary" className="text-sage hover:underline">Itinerary page</a>.
                </>
            ),
        },
        {
            question: "Is the area safe?",
            answer: "Yes, the city is very safe and the \"Tourist Corridor\" between Cabo San Lucas and San José del Cabo is heavily patrolled by federal and local security forces to protect the tourism economy. The Cape also has enhanced security and verifies that everyone coming into the hotel is either a registered guest or specifically invited.",
        },
        {
            question: "How do we find flights?",
            answer: (
                <>
                    We suggest using <a href="https://www.google.com/travel/flights" target="_blank" rel="noopener noreferrer" className="text-sage hover:underline">Google Flights</a> and putting <strong>SJD</strong> as the destination, flying in on Thursday December 10th and departing on Sunday December 13th.
                </>
            ),
        },
        {
            question: "Is there anything you recommend doing in the area?",
            answer: "If you have an extra day, we highly recommend renting a car or booking transport to Balandra Beach in La Paz. It is the most beautiful beach we have ever been to (they only allow 450 visitors a day, so arrive early!). If you do not have the whole day, we recommend going to Marina Cabo San Lucas and taking a boat tour.",
        },
        {
            question: "Where should we stay?",
            answer: (
                <>
                    Our wedding will be held at <strong>The Cape, a Thompson Hotel, by Hyatt</strong> in Cabo San Lucas, Mexico. We have secured a room block for our guests with a minimum stay of 3 days that gives a discount for The Cape. You are welcome to stay at any hotel you want. You can book The Cape using our <a href="https://www.hyatt.com/events/en-US/group-booking/CSLTH/G-CABO" target="_blank" rel="noopener noreferrer" className="text-sage hover:underline">room block link</a>.
                </>
            ),
        },
        {
            question: "Are there any alternative hotels you recommend?",
            answer: (
                <>
                    For your convenience, we suggest you book a hotel on the "San Lucas" side of Cabo, and not the "San Jose del Cabo" side. For a more affordable option within walking distance of the wedding venue, we recommend checking out <a href="https://reservas.brisas.com.mx/44/rooms" target="_blank" rel="noopener noreferrer" className="text-sage hover:underline">The Sunrock Hotel and Suites</a>. The <a href="https://www.ihg.com/holidayinnexpress/hotels/us/en/cabo-san-lucas/sjdsl/hoteldetail" target="_blank" rel="noopener noreferrer" className="text-sage hover:underline">Holiday Inn Express Cabo San Lucas</a> is also very close. If you are looking for an all-inclusive experience, <a href="https://www.pueblobonito.com/resorts/rose" target="_blank" rel="noopener noreferrer" className="text-sage hover:underline">Pueblo Bonito Rosé Resort & Spa</a> is a great option about 20 minutes away. Please contact us for more suggestions.
                </>
            ),
        },
        {
            question: "How do we get from the airport to the hotel?",
            answer: (
                <>
                    We suggest booking through the "Private Transport" option listed on our <a href="/travel" className="text-sage hover:underline">Travel & Accommodations page</a>. You can also take an official taxi, Uber, or InDrive from Los Cabos International Airport (SJD). For taxis, go through immigration, skip the information booths, and find the yellow "authorized taxi" booth outside. For Uber/InDrive, you must go upstairs to the departures level to be picked up.
                </>
            ),
        },
        {
            question: "How can we contact you?",
            answer: (
                <>
                    You can email us anytime at <a href="mailto:aryaandchrista@gmail.com" className="text-sage hover:underline">aryaandchrista@gmail.com</a>.
                </>
            ),
        },
    ];

    return (
        <div className="w-full max-w-3xl px-4 py-8 md:py-12 animate-fade-in text-left">
            <h1 className="text-5xl md:text-7xl font-script mb-16 text-center">Frequently Asked Questions</h1>

            <div className="space-y-8">
                {faqs.map((faq, index) => (
                    <div key={index} className="border-b border-zinc-200 pb-6">
                        <h3 className="text-xl font-sans font-medium mb-3 text-black">
                            {faq.question}
                        </h3>
                        <p className="text-zinc-600 font-karla leading-relaxed">
                            {faq.answer}
                        </p>
                    </div>
                ))}
            </div>

            <div className="mt-16 text-center">
                <p className="text-zinc-500 font-karla">
                    Have more questions?{" "}
                    <a href="/contact" className="text-sage hover:underline underline-offset-4">
                        Contact us
                    </a>
                </p>
            </div>
        </div>
    );
}