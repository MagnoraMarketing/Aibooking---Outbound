import { z } from 'zod';

const BASE_URL = 'https://api.cal.com/v2';

// Read when a booking call is made, so the app builds and runs without
// Cal.com configured.
function calConfig() {
  for (const name of ['CALCOM_API_KEY', 'CALCOM_EVENT_TYPE_ID', 'CALCOM_EVENT_DURATION', 'CALCOM_USERNAME', 'CALCOM_EVENT_SLUG']) {
    if (!process.env[name]) throw new Error(`${name} is required`);
  }
  return {
    apiKey: process.env.CALCOM_API_KEY!,
    eventTypeId: parseInt(process.env.CALCOM_EVENT_TYPE_ID!, 10),
    eventDuration: parseInt(process.env.CALCOM_EVENT_DURATION!, 10),
    username: process.env.CALCOM_USERNAME!,
    eventSlug: process.env.CALCOM_EVENT_SLUG!,
  };
}

const slotSchema = z.object({
  time: z.string(),
  attendees: z.number().optional(),
  bookingId: z.string().optional(),
});

const availabilityResponseSchema = z.object({
  status: z.literal('success'),
  data: z.object({
    slots: z.record(z.string(), z.array(slotSchema))
  })
});

type Slot = z.infer<typeof slotSchema>;

export type BookingDetails = {
  name: string;
  email: string;
  company: string;
  phone: string;
  timezone: string;
  notes?: string;
  startTime: string;
};

export type AvailabilityResponse = {
  success: boolean;
  availability?: {
    slots: Slot[];
  };
  message?: string;
  error?: string;
};

export type BookingResponse = {
  success: boolean;
  booking?: {
    data: {
      id: number;
      uid: string;
      title: string;
      description?: string;
      hosts: Array<{
        id: number;
        name: string;
        username: string;
        timeZone: string;
      }>;
      status: string;
      cancellationReason?: string;
      reschedulingReason?: string;
      rescheduledFromUid?: string;
      start: string;
      end: string;
      duration: number;
      eventTypeId: number;
      eventType: {
        id: number;
        slug: string;
      };
      meetingUrl?: string;
      location?: string;
      absentHost?: boolean;
      createdAt: string;
      metadata?: Record<string, unknown>;
      attendees: Array<{
        name: string;
        email: string;
        timeZone: string;
        language?: string;
      }>;
      guests?: string[];
      bookingFieldsResponses?: Record<string, unknown>;
    };
    status: 'success';
  };
  message?: string;
  error?: string;
};

export async function getAvailability(days: number = 5): Promise<AvailabilityResponse> {
  try {
    const startTime = new Date().toISOString();
    const endTime = new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
    
    const params = new URLSearchParams({
      startTime,
      endTime,
      eventTypeId: calConfig().eventTypeId.toString(),
      eventTypeSlug: calConfig().eventSlug,
      duration: calConfig().eventDuration.toString(),
    });

    // Add username list parameter
    params.append('usernameList[]', calConfig().username);
    
    const url = `${BASE_URL}/slots/available?${params}`;

    console.log('Fetching availability from:', url);
    
    const response = await fetch(url, {
      headers: {
        Authorization: `Bearer ${calConfig().apiKey}`,
        'Content-Type': 'application/json',
      },
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error('Failed to fetch availability:', {
        status: response.status,
        statusText: response.statusText,
        error: errorText,
      });
      throw new Error(`Failed to fetch availability: ${response.statusText}`);
    }

    const data = await response.json();
    console.log('Availability response:', JSON.stringify(data, null, 2));
    
    // Validate the response
    const parsed = availabilityResponseSchema.parse(data);
    
    // Convert the date-grouped slots into a flat array
    const slots = Object.values(parsed.data.slots).flat();
    
    return {
      success: true,
      availability: { slots }
    };
  } catch (error) {
    console.error('Failed to fetch availability:', error);
    return {
      success: false,
      error: 'Failed to fetch availability'
    };
  }
}

export async function createBooking(details: BookingDetails): Promise<BookingResponse> {
  try {
    const response = await fetch(`${BASE_URL}/bookings`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${calConfig().apiKey}`,
        'Content-Type': 'application/json',
        'cal-api-version': '2024-08-13'
      },
      body: JSON.stringify({
        eventTypeId: calConfig().eventTypeId,
        start: details.startTime,
        attendee: {
          name: details.name,
          email: details.email,
          timeZone: details.timezone
        },
        bookingFieldsResponses: {
          company: details.company,
          phone: details.phone,
          notes: details.notes
        }
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error('Failed to create booking:', {
        status: response.status,
        statusText: response.statusText,
        error: errorText,
      });
      throw new Error(`Failed to create booking: ${response.statusText}`);
    }

    const booking = await response.json();
    return {
      success: true,
      booking
    };
  } catch (error) {
    console.error('Failed to create booking:', error);
    return {
      success: false,
      error: 'Failed to create booking'
    };
  }
}
